// The rows of a re-check run (R1-92, design §8.4): start, entries, heartbeat, finish, fail, and the
// approval of the list by a PRB admin, with the late applications when that person asked for it.
// The start, the finish, the fail and the approval take the lock of the drive and read the rows
// again. The entries and the heartbeat take no lock on the drive: a run can take minutes. Each
// write of a run needs the state `running`, so a run that was replaced writes nothing.
import { sql } from 'kysely';
import {
  approverOfRecheck,
  badInput,
  driveStateOf,
  invalidState,
  lockDrive,
  openRecheck,
  planPublish,
  refuse,
  sameMarker,
} from './store.js';
import { totalsOf } from './recheck-marks.js';
import type { MarkBytes } from './recheck-marks.js';
import type {
  Db,
  LateRun,
  OpenRecheckMarks,
  Outcome,
  PublishPlan,
  PublishState,
  RecheckEntry,
  RecheckExpectation,
  RecheckFailure,
  RecheckMarker,
  RecheckRun,
  RecheckRunView,
  Trx,
} from './types.js';

/** The entries of 1 insert statement (13 parameters each). */
const ITEM_GROUP = 500;
/** The chunks of marks of 1 insert statement (1000 bytes each). */
const MARK_GROUP = 200;

/** The plan under the lock, when it is the plan that the caller saw. */
async function expectedPlan(
  trx: Trx,
  input: { driveCode: string; version: number; expect: RecheckExpectation },
): Promise<Outcome<{ plan: Exclude<PublishPlan, { kind: 'first' }>; state: PublishState }>> {
  const { driveCode, version, expect } = input;
  const plan = await planPublish(trx, { driveCode, version });
  if (!plan.ok) {
    return plan;
  }
  const state: PublishState = plan.kind === 'renew' ? 'awaiting_recheck' : 'approved';
  if (plan.kind === 'first' || plan.kind !== expect.kind) {
    return invalidState(state);
  }
  if (
    plan.kind === 'renew' &&
    (expect.kind !== 'renew' || !sameMarker(plan.stored, expect.stored))
  ) {
    return invalidState(state);
  }
  return { ok: true, plan, state };
}

/**
 * Starts a run: 1 row in the state `running`. `marker`: the applications now. A `renew` with the
 * marker of the open list gives `invalid_state`, because nothing changed. A run that works gives
 * `recheck_running`; a run with no heartbeat for `deadMs` is dead and becomes `failed`. The version
 * and its open list do not change before the finish. All times of the heartbeat are of the database.
 */
export async function startRecheck(
  trx: Trx,
  input: {
    driveCode: string;
    version: number;
    expect: RecheckExpectation;
    marker: RecheckMarker;
    now: Date;
    deadMs: number;
  },
): Promise<Outcome<{ runId: string }>> {
  const { driveCode, version, marker, now, deadMs } = input;
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const expected = await expectedPlan(trx, input);
  if (!expected.ok) {
    return expected;
  }
  if (expected.plan.kind === 'renew' && sameMarker(expected.plan.stored, marker)) {
    return invalidState(expected.state);
  }
  const running = await sql<{ id: string; dead: boolean }>`select id::text as id,
      heartbeat_at < clock_timestamp() - make_interval(secs => ${deadMs / 1000}) as dead
    from drive_config_recheck where drive_code = ${driveCode} and state = 'running'`.execute(trx);
  const old = running.rows[0];
  if (old?.dead === false) {
    return refuse('recheck_running');
  }
  if (old !== undefined) {
    await sql`update drive_config_recheck set state = 'failed', failure = 'interrupted'
      where id = ${old.id}::bigint`.execute(trx);
  }
  const inserted = await sql<{ id: string }>`insert into drive_config_recheck (drive_code,
      from_version, to_version, state, made_at, checked, not_eligible, fee_changed, other_version,
      marker_count, total, heartbeat_at)
    values (${driveCode}, ${expected.plan.fromVersion}, ${version}, 'running', ${now}, 0, 0, 0, 0,
      0, ${marker.count}, clock_timestamp())
    returning id::text as id`.execute(trx);
  const runId = inserted.rows[0]?.id;
  if (runId === undefined) {
    throw new Error('recheck_insert_failed');
  }
  return { ok: true, runId };
}

function entryValues(recheckId: string, entry: RecheckEntry) {
  if (entry.kind === 'not_eligible') {
    return sql`(${recheckId}::bigint, ${entry.applicationId}, 'not_eligible', ${entry.status},
      null, ${entry.ageResult}, ${JSON.stringify(entry.failedRules)}::jsonb, null, null, null, null,
      null)`;
  }
  const { oldFee, newFee } = entry;
  const paise = (fee: typeof oldFee): number | null => (typeof fee === 'number' ? fee : null);
  const code = (fee: typeof oldFee): string | null => (typeof fee === 'number' ? null : fee.code);
  return sql`(${recheckId}::bigint, ${entry.applicationId}, 'fee_change', ${entry.status},
    ${entry.channel}, null, null, ${paise(oldFee)}::bigint, ${code(oldFee)},
    ${paise(newFee)}::bigint, ${code(newFee)}, ${entry.differencePaise}::bigint)`;
}

/** Writes entries. An entry of an application that is already in the list gets the new values. */
async function writeEntries(
  trx: Trx,
  recheckId: string,
  entries: readonly RecheckEntry[],
): Promise<void> {
  for (let start = 0; start < entries.length; start += ITEM_GROUP) {
    const group = entries.slice(start, start + ITEM_GROUP);
    await sql`insert into drive_config_recheck_item (recheck_id, application_id, kind, status,
        channel, age_result, failed_rules, old_fee_paise, old_fee_code, new_fee_paise,
        new_fee_code, difference_paise)
      values ${sql.join(group.map((entry) => entryValues(recheckId, entry)))}
      on conflict (recheck_id, application_id, kind) do update set status = excluded.status,
        channel = excluded.channel, age_result = excluded.age_result,
        failed_rules = excluded.failed_rules, old_fee_paise = excluded.old_fee_paise,
        old_fee_code = excluded.old_fee_code, new_fee_paise = excluded.new_fee_paise,
        new_fee_code = excluded.new_fee_code, difference_paise = excluded.difference_paise,
        dropped = false`.execute(trx);
  }
}

async function writeMarks(
  trx: Trx,
  recheckId: string,
  marks: MarkBytes,
  chunks: readonly number[],
): Promise<void> {
  for (let start = 0; start < chunks.length; start += MARK_GROUP) {
    const group = chunks.slice(start, start + MARK_GROUP);
    await sql`insert into drive_config_recheck_mark (recheck_id, chunk, marks)
      values ${sql.join(
        group.map((chunk) => sql`(${recheckId}::bigint, ${chunk}, ${marks.get(chunk)})`),
      )}
      on conflict (recheck_id, chunk) do update set marks = excluded.marks`.execute(trx);
  }
}

/** Locks the row of a run against a replacement. `false`: the run does not work any more. */
async function isRunning(trx: Trx, runId: string): Promise<boolean> {
  const found = await sql`select from drive_config_recheck
    where id = ${runId}::bigint and state = 'running' for share`.execute(trx);
  return found.rows.length === 1;
}

/** Writes 1 group of entries of a run. `false`: the run does not work any more. */
export async function writeRecheckItems(
  trx: Trx,
  runId: string,
  entries: readonly RecheckEntry[],
): Promise<boolean> {
  if (!(await isRunning(trx, runId))) {
    return false;
  }
  await writeEntries(trx, runId, entries);
  return true;
}

/** The heartbeat and the progress of a run. `false`: the run does not work any more. */
export async function beatRecheck(trx: Trx, runId: string, checked: number): Promise<boolean> {
  const changed = await sql`update drive_config_recheck set heartbeat_at = clock_timestamp(),
      checked = ${checked}
    where id = ${runId}::bigint and state = 'running'`.execute(trx);
  return changed.numAffectedRows === 1n;
}

/** Writes the counts of a list: from the marks, and from the entries that are not dropped. */
async function writeCounts(
  trx: Trx,
  recheckId: string,
  marks: MarkBytes,
): Promise<{ checked: number; notEligible: number; feeChanged: number }> {
  const { total, cancelled, undecided, sum } = totalsOf(marks);
  const written = await sql<{
    checked: number;
    not_eligible: number;
    fee_changed: number;
  }>`update drive_config_recheck set total = ${total}, checked = ${total - cancelled},
      cancelled = ${cancelled}, undecided = ${undecided}, marker_count = ${total},
      marker_sum = ${sum},
      not_eligible = item.not_eligible, fee_changed = item.fee_changed
    from (select count(*) filter (where kind = 'not_eligible')::int as not_eligible,
        count(*) filter (where kind = 'fee_change')::int as fee_changed
      from drive_config_recheck_item
      where recheck_id = ${recheckId}::bigint and not dropped) as item
    where id = ${recheckId}::bigint
    returning checked, drive_config_recheck.not_eligible,
      drive_config_recheck.fee_changed`.execute(trx);
  const row = written.rows[0];
  if (row === undefined) {
    throw new Error('recheck_row_missing');
  }
  return { checked: row.checked, notEligible: row.not_eligible, feeChanged: row.fee_changed };
}

/**
 * The end of a run (design §8.4 corrigendum points 1 and 2): the list is complete, and the version
 * goes to `awaiting_recheck`. The published version does not change until a PRB admin approves the
 * list. An older open list becomes `stale`. `actorId`: the person who started the run. A refusal
 * means that the version or the run changed: the caller then calls failRecheck.
 */
export async function finishRecheck(
  trx: Trx,
  input: {
    runId: string;
    driveCode: string;
    version: number;
    actorId: string;
    now: Date;
    expect: RecheckExpectation;
    run: RecheckRun;
  },
): Promise<
  Outcome<{
    state: 'awaiting_recheck';
    recheck: { checked: number; notEligible: number; feeChanged: number };
  }>
> {
  const { runId, driveCode, version, actorId, now, run } = input;
  await lockDrive(trx, driveCode);
  const expected = await expectedPlan(trx, input);
  if (!expected.ok) {
    return expected;
  }
  if (!(await isRunning(trx, runId))) {
    return invalidState(expected.state);
  }
  await writeEntries(trx, runId, run.rest);
  await writeMarks(trx, runId, run.marks, [...run.marks.keys()]);
  const recheck = await writeCounts(trx, runId, run.marks);
  await sql`update drive_config_recheck set state = 'stale'
    where drive_code = ${driveCode} and to_version = ${version}
      and state = 'awaiting_approval'`.execute(trx);
  await sql`update drive_config_recheck set state = 'awaiting_approval'
    where id = ${runId}::bigint`.execute(trx);
  await sql`update drive_config_publish set state = 'awaiting_recheck', published_by = ${actorId},
      published_at = ${now}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  return { ok: true, state: 'awaiting_recheck', recheck };
}

/** Ends a run with no list. `false`: the run does not work any more. */
export async function failRecheck(
  trx: Trx,
  input: { runId: string; driveCode: string; failure: RecheckFailure },
): Promise<boolean> {
  await lockDrive(trx, input.driveCode);
  const changed = await sql`update drive_config_recheck set state = 'failed',
      failure = ${input.failure}
    where id = ${input.runId}::bigint and state = 'running'`.execute(trx);
  return changed.numAffectedRows === 1n;
}

/** A run of the drive works now (not a dead run). The start checks it again under the lock. */
export async function recheckWorks(db: Db, driveCode: string, deadMs: number): Promise<boolean> {
  const found = await sql`select from drive_config_recheck where drive_code = ${driveCode}
    and state = 'running'
    and heartbeat_at >= clock_timestamp() - make_interval(secs => ${deadMs / 1000})`.execute(db);
  return found.rows.length > 0;
}

/**
 * The newest run of a version when it works or failed, else `null`. A dead run shows as failed. A
 * failed run shows only while a publish of the version is possible: not for a live version.
 */
export async function readRecheckRun(
  db: Db,
  driveCode: string,
  version: number,
  deadMs: number,
): Promise<RecheckRunView | null> {
  if (badInput(driveCode, version) !== null) {
    return null;
  }
  const found = await sql<{
    state: string;
    checked: number;
    total: number | null;
    made_at: Date;
    failure: RecheckFailure | null;
    dead: boolean | null;
    open: boolean;
  }>`select state, checked, total, made_at, failure,
      heartbeat_at < clock_timestamp() - make_interval(secs => ${deadMs / 1000}) as dead,
      exists (select from drive_config_publish as publish
        where publish.drive_code = ${driveCode} and publish.version = ${version}
          and publish.state in ('approved', 'awaiting_recheck')) as open
    from drive_config_recheck where drive_code = ${driveCode} and to_version = ${version}
    order by id desc limit 1`.execute(db);
  const row = found.rows[0];
  if (row === undefined || (row.state !== 'running' && row.state !== 'failed')) {
    return null;
  }
  const dead = row.state === 'running' && row.dead === true;
  if ((dead || row.state === 'failed') && !row.open) {
    return null;
  }
  return {
    state: row.state === 'failed' || dead ? 'failed' : 'running',
    checked: row.checked,
    total: row.total ?? 0,
    startedAt: row.made_at,
    failure: dead ? 'interrupted' : row.failure,
  };
}

/**
 * The open list of a version with its marks, for the late check. `null`: no open list, or a list
 * from before R1-92, which has no marks.
 */
export async function readOpenMarks(
  db: Db,
  driveCode: string,
  version: number,
): Promise<OpenRecheckMarks | null> {
  if (badInput(driveCode, version) !== null) {
    return null;
  }
  const open = await openRecheck(db, driveCode, version);
  if (open === undefined || open.total === null) {
    return null;
  }
  const rows = await sql<{ chunk: number; marks: Buffer }>`select chunk, marks
    from drive_config_recheck_mark where recheck_id = ${open.id}::bigint`.execute(db);
  return {
    recheckId: open.id,
    marker: open.marker,
    marks: new Map(rows.rows.map((row) => [row.chunk, row.marks])),
  };
}

/** Writes the late applications in the open list. An entry that is no longer true is dropped. */
async function writeLate(trx: Trx, recheckId: string, run: LateRun): Promise<void> {
  const { changed, entries, marks, chunks } = run;
  for (const kind of ['not_eligible', 'fee_change'] as const) {
    const still = entries.filter((entry) => entry.kind === kind).map((e) => e.applicationId);
    await sql`update drive_config_recheck_item set dropped = true
      where recheck_id = ${recheckId}::bigint and kind = ${kind} and not dropped
        and application_id = any(${changed}::text[])
        and not application_id = any(${still}::text[])`.execute(trx);
  }
  await writeEntries(trx, recheckId, entries);
  await writeMarks(trx, recheckId, marks, chunks);
  await writeCounts(trx, recheckId, marks);
  await sql`update drive_config_recheck set late = ${changed.length}
    where id = ${recheckId}::bigint`.execute(trx);
}

/**
 * A PRB admin approves the re-check list (design §8.4 corrigendum point 3): the version is live.
 * The drive must still be ready (`drive_not_ready`, as the publish). A person who worked on the
 * version cannot approve (recheckApproverRefusal). `check` is 1 of 2:
 * - `marker`: the applications now. Another marker than that of the list gives `recheck_stale`.
 * - `late`: the late applications of the open list `open`, which the caller checked with no
 *   transaction. They go into the list. Another open list gives `invalid_state`.
 * `seen`: the ID of the list that the person read. Another open list gives `recheck_stale`.
 */
export async function approveRecheck(
  trx: Trx,
  input: {
    driveCode: string;
    version: number;
    actorId: string;
    reason: string | null;
    now: Date;
    seen?: string | undefined;
  } & ({ marker: RecheckMarker } | { late: { open: OpenRecheckMarks; run: LateRun } }),
): Promise<Outcome<{ state: 'published'; fromVersion: number }>> {
  const { driveCode, version, actorId, reason, now } = input;
  const bad = badInput(driveCode, version);
  if (bad !== null) {
    return bad;
  }
  await lockDrive(trx, driveCode);
  const allowed = await approverOfRecheck(trx, { driveCode, version, actorId });
  if (!allowed.ok) {
    return allowed;
  }
  const { open } = allowed;
  if ((await driveStateOf(trx, driveCode)) !== 'ready') {
    return refuse('drive_not_ready');
  }
  if (input.seen !== undefined && input.seen !== open.id) {
    return refuse('recheck_stale');
  }
  if ('late' in input) {
    const { late } = input;
    if (late.open.recheckId !== open.id || !sameMarker(late.open.marker, open.marker)) {
      return invalidState('awaiting_recheck');
    }
    if (late.run.changed.length > 0) {
      await writeLate(trx, open.id, late.run);
    }
  } else if (!sameMarker(open.marker, input.marker)) {
    return refuse('recheck_stale');
  }
  // The old published row first: a drive has at most 1 published row (unique index).
  await sql`update drive_config_publish set state = 'superseded', superseded_at = ${now}
    where drive_code = ${driveCode} and state = 'published'`.execute(trx);
  await sql`update drive_config_publish set state = 'published', live_at = ${now}
    where drive_code = ${driveCode} and version = ${version}`.execute(trx);
  await sql`update drive_config_recheck set state = 'approved', decided_by = ${actorId},
      decided_at = ${now}, reason = ${reason}
    where id = ${open.id}::bigint`.execute(trx);
  return { ok: true, state: 'published', fromVersion: open.fromVersion };
}
