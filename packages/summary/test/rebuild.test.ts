// runSummaryRebuild (design 6.4 rule 5): the rebuild job. It makes all summary rows again from the
// drive databases at any time: it reads the applications of each ready drive in batches of id,
// and writes the summary rows in the central database. A summary row changes when the drive row
// has a higher version, or the same version and other values (a false summary row). A lower
// version never replaces a higher version, so the rebuild is safe while the copy job runs. Then
// it calculates the statistics of the drive again. It does not write to a drive database.
import { withAudit } from '@prb/audit';
import {
  bootstrapRoles,
  createDriveDatabase,
  migrateAllDrives,
  migrateCentral,
  STAFF_ACCOUNT_MIGRATION,
} from '@prb/db';
import {
  APP_PASSWORD,
  CTX_C,
  F1,
  F2,
  GROUPS,
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  addUnreadyDrives,
  auditCounts,
  driveDb,
  insertApplications,
  rejection,
  startSecondServer,
  withAdmin,
  type AuditWorld,
  type SummaryApplication,
} from '@prb/test-world';
import { freePort } from '@prb/testing';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SummaryError,
  runDriveStatistics,
  runSummaryCopy,
  runSummaryRebuild,
  type SummaryCopyEntry,
  type SummaryJobDeps,
  type SummaryRebuildEntry,
} from '../src/index.js';
import {
  recordingLogger,
  signal,
  startSummaryWorld,
  type LogLine,
  type SummaryRow,
  type SummaryWorld,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
const ACTION = 'summary.rebuild';
const STATISTICS_ACTION = 'drive_statistics.calculate';
const JOB_ACTORS = ['summary-copy', 'drive-statistics', 'summary-rebuild'];
const SILENT = recordingLogger().logger;

let sw: SummaryWorld;
let world: AuditWorld;

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
});

afterAll(async () => {
  await world.stop();
});

// The counts of a batch (the new_value of its audit_event row). The entry of a drive also has
// the count deleted (item plan L6).
type Counts = Omit<SummaryRebuildEntry, 'drive' | 'status' | 'deleted'>;

interface Result {
  entries: SummaryRebuildEntry[];
}

interface Started {
  done: Promise<Result>;
  lines: LogLine[];
}

// A rebuild run as prb_app with a recording logger. The test waits for `done`.
function start(options: { driveCode?: string } = {}, deps: Partial<SummaryJobDeps> = {}): Started {
  const log = recordingLogger();
  const done = runSummaryRebuild(
    { centralDatabaseUrl: world.appUrl, logger: log.logger, ...deps },
    options,
  );
  return { done, lines: log.lines };
}

async function rebuild(
  options: { driveCode?: string } = {},
  deps: Partial<SummaryJobDeps> = {},
): Promise<{ result: Result; lines: LogLine[] }> {
  const started = start(options, deps);
  const result = await started.done;
  return { result, lines: started.lines };
}

function copy(): Promise<{ entries: SummaryCopyEntry[] }> {
  return runSummaryCopy({ centralDatabaseUrl: world.appUrl, logger: SILENT });
}

function statistics(): Promise<unknown> {
  return runDriveStatistics({ centralDatabaseUrl: world.appUrl, logger: SILENT });
}

function counts(
  read: number,
  written: number,
  unchanged: number,
  newer: number,
  skipped: number,
): Counts {
  return { read, written, unchanged, newer, skipped };
}

function rebuilt(drive: string, c: Counts, deleted = 0): SummaryRebuildEntry {
  return { drive, status: 'rebuilt', ...c, deleted };
}

function zero(drive: string, status: SummaryRebuildEntry['status']): SummaryRebuildEntry {
  return { drive, status, ...counts(0, 0, 0, 0, 0), deleted: 0 };
}

function copied(drive: string, processed: number, written: number): SummaryCopyEntry {
  return { drive, status: 'copied', processed, written, ignored: processed - written };
}

function entryOf(result: Result, drive: string): SummaryRebuildEntry {
  const entry = result.entries.find((e) => e.drive === drive);
  if (entry === undefined) throw new Error(`no entry for ${drive}`);
  return entry;
}

function levelOf(lines: LogLine[], level: LogLine['level']): LogLine[] {
  return lines.filter((line) => line.level === level);
}

function expectNoText(values: readonly unknown[], texts: readonly string[]): void {
  const all = JSON.stringify(values);
  for (const text of texts) expect(all).not.toContain(text);
}

// State B plus F1 and F2. The copy job has not run: 8 unprocessed outbox rows.
async function stateBF(): Promise<void> {
  await sw.stateB();
  await insertApplications(sw.change, DRIVE_A, F1);
  await insertApplications(sw.change, DRIVE_B, F2);
}

function application(applicationNo: string, candidateId: string | null): SummaryApplication {
  return {
    applicationNo,
    candidateId,
    state: 'submitted',
    stage: 'application',
    paymentState: null,
    caste: null,
    gender: null,
    district: null,
    post: null,
  };
}

// An audited update of 1 column of an application.
function setColumn(
  database: string,
  applicationNo: string,
  column: 'state' | 'stage' | 'payment_state' | 'candidate_id',
  value: string | null,
): Promise<void> {
  return sw.change(database, applicationNo, async (trx) => {
    // 4 fixed statements: the column name is not a parameter.
    const statements = {
      state: sql`update application set state = ${value} where application_no = ${applicationNo}`,
      stage: sql`update application set stage = ${value} where application_no = ${applicationNo}`,
      payment_state: sql`update application set payment_state = ${value}
        where application_no = ${applicationNo}`,
      candidate_id: sql`update application set candidate_id = ${value}
        where application_no = ${applicationNo}`,
    };
    await statements[column].execute(trx);
  });
}

// A small linear congruential generator: the same seed gives the same numbers. next(n) gives an
// integer from 0 to n - 1.
function generator(seed: number): (n: number) => number {
  let x = seed >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x % n;
  };
}

interface SummaryChange {
  id: number;
  operation: string;
  drive_code: string;
  application_id: number;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
}

// The audit_change rows of candidate_summary, in the order of id.
function summaryChanges(): Promise<SummaryChange[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<SummaryChange>(
      "select id::int as id, operation, coalesce(new_row, old_row)->>'drive_code' as drive_code, (coalesce(new_row, old_row)->>'application_id')::int as application_id, old_row, new_row, db_user, actor_id, actor_role from audit_change where table_name = 'candidate_summary' order by id",
    );
    return found.rows;
  });
}

interface EventRow {
  actor_id: string | null;
  actor_role: string;
  ip: string | null;
  object_type: string | null;
  object_id: string | null;
  new_value: unknown;
}

// The audit_event rows of an action, in the order of id.
function events(database: string, action: string): Promise<EventRow[]> {
  return withAdmin(world, database, async (client) => {
    const found = await client.query<EventRow>(
      'select actor_id, actor_role, ip::text as ip, object_type, object_id, new_value from audit_event where action = $1 order by id',
      [action],
    );
    return found.rows;
  });
}

function rebuildEvent(drive: string, c: Counts): EventRow {
  return {
    actor_id: 'summary-rebuild',
    actor_role: 'system',
    ip: null,
    object_type: 'drive',
    object_id: drive,
    new_value: c,
  };
}

// [operation, application_id, old candidate, new candidate, old version, new version, actor].
function changeOf(c: SummaryChange): unknown[] {
  return [
    c.operation,
    c.application_id,
    c.old_row?.candidate_id,
    c.new_row?.candidate_id,
    c.old_row?.version,
    c.new_row?.version,
    c.actor_id,
  ];
}

// In 1 audited change of drive_a: A-0002 loses cand-0002 (and gets payment_state paid), and
// A-0001 gets cand-0002. Then the outbox row of A-0002 is marked as admin, with the triggers on:
// the release of the copy is lost. The summary row of A-0002 still has cand-0002.
async function moveLostRelease(): Promise<void> {
  await sw.change(DRIVE_A, 'A-0002', async (trx) => {
    await sql`update application set candidate_id = null, payment_state = 'paid'
      where application_no = 'A-0002'`.execute(trx);
    await sql`update application set candidate_id = 'cand-0002'
      where application_no = 'A-0001'`.execute(trx);
  });
  const marked = await withAdmin(world, DRIVE_A, async (admin) => {
    await admin.query(
      'update summary_outbox set processed_at = clock_timestamp() where application_id = 2 and processed_at is null',
    );
    const found = await admin.query<{ n: number }>(
      "select count(*)::int as n from audit_change where table_name = 'summary_outbox' and operation = 'UPDATE' and db_user <> 'prb_app' and (new_row->>'application_id')::int = 2",
    );
    return found.rows[0]?.n;
  });
  expect(marked).toBe(1);
  expect(rowOf(await sw.summaryRows(), 'drive_a', 2)).toMatchObject({
    candidate_id: 'cand-0002',
    version: 1,
  });
}

// The count of audit_change rows of candidate_summary whose version goes down.
function versionDowns(): Promise<number> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ n: number }>(
      "select count(*)::int as n from audit_change where table_name = 'candidate_summary' and operation = 'UPDATE' and (new_row->>'version')::bigint < (old_row->>'version')::bigint",
    );
    return found.rows[0]?.n ?? -1;
  });
}

// to_jsonb of each application row of the database, in the order of id.
function applicationRows(database: string): Promise<unknown[]> {
  return withAdmin(world, database, async (client) => {
    const found = await client.query<{ row: unknown }>(
      'select to_jsonb(a) as row from application a order by a.id',
    );
    return found.rows.map((r) => r.row);
  });
}

// The count of summary rows of a drive.
function summaryCount(code: string): Promise<number> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ n: number }>(
      'select count(*)::int as n from candidate_summary where drive_code = $1',
      [code],
    );
    return found.rows[0]?.n ?? -1;
  });
}

function rowOf(rows: SummaryRow[], code: string, applicationId: number): SummaryRow | undefined {
  return rows.find((r) => r.drive_code === code && r.application_id === applicationId);
}

// Changes in prb_central as admin, with no trigger (no audit row).
function asAdmin(fn: (admin: pg.Client) => Promise<unknown>): Promise<void> {
  return world.guardOff(CENTRAL, async (admin) => {
    await fn(admin);
  });
}

interface StatisticChange {
  table_name: string;
  operation: string;
  drive_code: string;
  actor_id: string | null;
}

// The audit_change rows of drive_statistic and drive_statistic_run, in the order of id.
function statisticChanges(): Promise<StatisticChange[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<StatisticChange>(
      "select table_name, operation, coalesce(new_row, old_row)->>'drive_code' as drive_code, actor_id from audit_change where table_name in ('drive_statistic', 'drive_statistic_run') order by id",
    );
    return found.rows;
  });
}

// The counts of the changes by table, operation, drive and actor.
function changeCounts(changes: readonly StatisticChange[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const c of changes) {
    const key = `${c.table_name} ${c.operation} ${c.drive_code} ${c.actor_id ?? ''}`;
    result[key] = (result[key] ?? 0) + 1;
  }
  return result;
}

type Group = readonly (string | null)[];

// The rows of drive_statistic of a drive (group and count), in a fixed order.
async function statisticRows(drive: string): Promise<string[]> {
  const rows = await withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ row: string }>(
      'select jsonb_build_array(stage, state, category, gender, district, post, application_count)::text as row from drive_statistic where drive_code = $1',
      [drive],
    );
    return found.rows.map((r) => r.row);
  });
  return rows.map((r) => JSON.stringify(JSON.parse(r))).sort();
}

function expectedRows(...rows: (readonly [Group, number])[]): string[] {
  return rows.map(([group, count]) => JSON.stringify([...group, count])).sort();
}

// drive_statistic and drive_statistic_run are as in TC-R1-04-39.
async function expectStatisticsOf39(): Promise<void> {
  expect(await statisticRows('drive_a')).toEqual(
    expectedRows([GROUPS.G1, 3], [GROUPS.G2, 1], [GROUPS.G3, 1], [GROUPS.G4, 1]),
  );
  expect(await statisticRows('drive_b')).toEqual(expectedRows([GROUPS.GB, 2]));
  const runs = await withAdmin(world, CENTRAL, async (client) => {
    const found = await client.query<{ drive_code: string; a: number; g: number }>(
      'select drive_code, application_count as a, group_count as g from drive_statistic_run order by drive_code collate "C"',
    );
    return found.rows.map((r) => [r.drive_code, r.a, r.g]);
  });
  expect(runs).toEqual([
    ['drive_a', 6, 4],
    ['drive_b', 2, 1],
  ]);
}

// Audited inserts `A-<n>` / `cand-<n>` for n from `from`, `count` times, in 10 lanes, each lane
// with its own pool of 1 connection.
async function manyApplications(database: string, from: number, count: number): Promise<void> {
  const lanes = Array.from({ length: 10 }, () => world.appDb(database, 1));
  await Promise.all(
    lanes.map(async (db, lane) => {
      for (let i = lane; i < count; i += lanes.length) {
        const n = String(from + i);
        const applicationNo = `A-${n}`;
        await withAudit(db, { ...CTX_C, objectId: applicationNo }, async (trx) => {
          await sql`insert into application (application_no, name, candidate_id, state, stage)
            values (${applicationNo}, ${`Test ${applicationNo}`}, ${`cand-${n}`}, 'submitted',
              'application')`.execute(trx);
        });
      }
    }),
  );
}

// All rows of the 3 central tables of the summary, as text.
function centralTables(): Promise<string[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result: string[] = [];
    for (const found of [
      await client.query<{ rows: string }>(
        "select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb)::text as rows from candidate_summary t",
      ),
      await client.query<{ rows: string }>(
        "select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb)::text as rows from drive_statistic t",
      ),
      await client.query<{ rows: string }>(
        "select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]'::jsonb)::text as rows from drive_statistic_run t",
      ),
    ]) {
      result.push(found.rows[0]?.rows ?? '');
    }
    return result;
  });
}

// The app URL of prb_central with a port where no server listens.
async function deadCentralUrl(): Promise<string> {
  const url = new URL(world.appUrl);
  url.port = String(await freePort());
  return url.toString();
}

describe('runSummaryRebuild', () => {
  it('TC-R1-04-51 the rebuild makes all summaries from the drive databases', async () => {
    await stateBF();
    expect(await sw.summaryRows()).toEqual([]);
    const before = await auditCounts(world);

    const { result, lines } = await rebuild();

    expect(result).toEqual({
      entries: [
        rebuilt('drive_a', counts(6, 6, 0, 0, 0)),
        rebuilt('drive_b', counts(2, 2, 0, 0, 0)),
      ],
    });
    expect(await sw.summaryRows()).toHaveLength(8);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await sw.summaryMismatches('drive_b')).toBe(0);
    for (const database of [DRIVE_A, DRIVE_B]) {
      const outbox = await sw.outboxRows(database);
      expect(outbox.filter((r) => r.processed_at !== null)).toEqual([]);
    }
    expect((await sw.outboxRows(DRIVE_A)).length + (await sw.outboxRows(DRIVE_B)).length).toBe(8);
    // The audit rows: 1 event of each drive and 1 INSERT of each summary row, as prb_app with the
    // actor summary-rebuild. The drive databases have no new audit row.
    expect(await events(CENTRAL, ACTION)).toEqual([
      rebuildEvent('drive_a', counts(6, 6, 0, 0, 0)),
      rebuildEvent('drive_b', counts(2, 2, 0, 0, 0)),
    ]);
    const changes = await summaryChanges();
    expect(changes).toHaveLength(8);
    for (const c of changes) {
      expect(c).toMatchObject({
        operation: 'INSERT',
        db_user: 'prb_app',
        actor_id: 'summary-rebuild',
        actor_role: 'system',
      });
    }
    const after = await auditCounts(world);
    expect(after[DRIVE_A]).toEqual(before[DRIVE_A]);
    expect(after[DRIVE_B]).toEqual(before[DRIVE_B]);
    const info = levelOf(lines, 'info');
    expect(info).toHaveLength(1);
    expect(info[0]?.fields).toEqual({
      event: 'summary_rebuild_run',
      read: 8,
      written: 8,
      unchanged: 0,
      newer: 0,
      skipped: 0,
      deleted: 0,
      drivesSkipped: 0,
      drivesUnavailable: 0,
      drivesFailed: 0,
    });
    expect(levelOf(lines, 'error')).toEqual([]);
    expectNoText([lines, result], [APP_PASSWORD, 'postgres://', 'A-000', 'cand-000']);

    const copyResult = await copy();

    expect(copyResult.entries).toEqual([copied('drive_a', 6, 0), copied('drive_b', 2, 0)]);
    expect(await summaryChanges()).toEqual(changes);
  });

  it('TC-R1-04-52 the rebuild gives the same rows as the copy', async () => {
    await sw.stateB();
    const next = generator(42);
    const inserted: string[] = [];
    const states = ['draft', 'submitted', 'withdrawn', 'জমা'];
    const stages = ['application', 'scrutiny', 'exam', null];
    const payments = ['pending', 'paid', 'failed', null];
    let inserts = 30;
    let updates = 120;
    let candidate = 4101;
    while (inserts + updates > 0) {
      const insert = inserted.length === 0 || (inserts > 0 && next(inserts + updates) < inserts);
      if (insert) {
        const n = String(4031 - inserts);
        await insertApplications(sw.change, DRIVE_A, [application(`A-${n}`, `cand-${n}`)]);
        inserted.push(`A-${n}`);
        inserts -= 1;
        continue;
      }
      const applicationNo = inserted[next(inserted.length)] ?? '';
      const column = (['state', 'stage', 'payment_state', 'candidate_id'] as const)[next(4)];
      if (column === 'candidate_id') {
        await setColumn(DRIVE_A, applicationNo, column, `cand-${String(candidate)}`);
        candidate += 1;
      } else if (column === 'state') {
        await setColumn(DRIVE_A, applicationNo, column, states[next(states.length)] ?? null);
      } else if (column === 'stage') {
        await setColumn(DRIVE_A, applicationNo, column, stages[next(stages.length)] ?? null);
      } else {
        await setColumn(DRIVE_A, applicationNo, 'payment_state', payments[next(4)] ?? null);
      }
      updates -= 1;
    }
    await copy();
    // The rows of drive_a without copied_at (the time of the write).
    const withoutTime = (rows: SummaryRow[]): SummaryRow[] =>
      rows.filter((r) => r.drive_code === 'drive_a').map((r) => ({ ...r, copied_at: '' }));
    const recorded = withoutTime(await sw.summaryRows());
    expect(recorded).toHaveLength(30);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    await asAdmin((admin) =>
      admin.query("delete from candidate_summary where drive_code = 'drive_a'"),
    );
    const changes = await summaryChanges();

    const { result } = await rebuild({ driveCode: 'drive_a' });

    expect(result.entries).toEqual([rebuilt('drive_a', counts(30, 30, 0, 0, 0))]);
    expect(withoutTime(await sw.summaryRows())).toEqual(recorded);
    expect(await events(CENTRAL, ACTION)).toEqual([
      rebuildEvent('drive_a', counts(30, 30, 0, 0, 0)),
    ]);
    const added = (await summaryChanges()).slice(changes.length);
    expect(added).toHaveLength(30);
    expect(added.filter((c) => c.operation === 'INSERT')).toHaveLength(30);
  }, 120_000);

  it('TC-R1-04-53 the rebuild repairs a false summary, and is audited', async () => {
    await sw.stateB1();
    await asAdmin((admin) =>
      admin.query(
        "update candidate_summary set payment_state = 'paid' where drive_code = 'drive_a' and application_id = 2",
      ),
    );
    await asAdmin((admin) =>
      admin.query(
        "update candidate_summary set application_state = 'withdrawn' where drive_code = 'drive_a' and application_id = 6",
      ),
    );
    await asAdmin((admin) =>
      admin.query(
        "delete from candidate_summary where drive_code = 'drive_a' and application_id = 3",
      ),
    );
    const before = await auditCounts(world);
    const applications = [await applicationRows(DRIVE_A), await applicationRows(DRIVE_B)];
    const rowsBefore = await sw.summaryRows();
    const changes = await summaryChanges();

    const { result } = await rebuild();

    expect(result.entries).toEqual([
      rebuilt('drive_a', counts(6, 3, 3, 0, 0)),
      rebuilt('drive_b', counts(2, 0, 2, 0, 0)),
    ]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await sw.summaryMismatches('drive_b')).toBe(0);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 2)).toMatchObject({ payment_state: 'pending' });
    expect(rowOf(rows, 'drive_a', 6)).toMatchObject({ application_state: 'submitted' });
    expect(rowOf(rows, 'drive_a', 3)).toMatchObject({ application_no: 'A-0003' });
    const others = (list: SummaryRow[]): SummaryRow[] =>
      list.filter((r) => !(r.drive_code === 'drive_a' && [2, 3, 6].includes(r.application_id)));
    expect(others(rows)).toEqual(others(rowsBefore));
    expect(others(rows)).toHaveLength(5);
    expect(await events(CENTRAL, ACTION)).toEqual([
      rebuildEvent('drive_a', counts(6, 3, 3, 0, 0)),
      rebuildEvent('drive_b', counts(2, 0, 2, 0, 0)),
    ]);
    const added = (await summaryChanges()).slice(changes.length);
    expect(
      added.map((c) => [
        c.operation,
        c.application_id,
        c.old_row?.payment_state,
        c.old_row?.application_state,
      ]),
    ).toEqual([
      ['UPDATE', 2, 'paid', 'submitted'],
      ['INSERT', 3, undefined, undefined],
      ['UPDATE', 6, 'paid', 'withdrawn'],
    ]);
    for (const c of added) {
      expect(c).toMatchObject({ actor_id: 'summary-rebuild', actor_role: 'system' });
    }
    const after = await auditCounts(world);
    expect(after[DRIVE_A]).toEqual(before[DRIVE_A]);
    expect(after[DRIVE_B]).toEqual(before[DRIVE_B]);
    expect([await applicationRows(DRIVE_A), await applicationRows(DRIVE_B)]).toEqual(applications);

    await statistics();

    await expectStatisticsOf39();
  });

  it('TC-R1-04-53 (candidate released) the rebuild removes a candidate that the copy lost', async () => {
    await sw.stateB1();
    await setColumn(DRIVE_A, 'A-0003', 'candidate_id', null);
    // The copy is lost: the outbox row is marked, the summary row still has the candidate.
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = clock_timestamp() where processed_at is null',
      );
    });
    // An application that never had a candidate, not copied yet. Lead ruling of the item gate
    // R1-04 (finding 1): the rebuild upserts it too, as a summary row with candidate_id null.
    await insertApplications(sw.change, DRIVE_A, [application('A-0009', null)]);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 3)).toMatchObject({
      candidate_id: 'cand-0003',
      version: 1,
    });
    const changes = await summaryChanges();

    const { result } = await rebuild({ driveCode: 'drive_a' });

    expect(result.entries).toEqual([rebuilt('drive_a', counts(7, 2, 5, 0, 0))]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 3)).toMatchObject({ candidate_id: null, version: 2 });
    expect(rows.filter((r) => r.application_no === 'A-0009')).toEqual([
      expect.objectContaining({ candidate_id: null, version: 1 }),
    ]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const added = (await summaryChanges()).slice(changes.length);
    expect(
      added.map((c) => [
        c.operation,
        c.application_id,
        c.old_row?.candidate_id,
        c.new_row?.candidate_id,
        c.actor_id,
      ]),
    ).toEqual([
      ['UPDATE', 3, 'cand-0003', null, 'summary-rebuild'],
      ['INSERT', 7, undefined, null, 'summary-rebuild'],
    ]);
    expect(await events(CENTRAL, ACTION)).toEqual([rebuildEvent('drive_a', counts(7, 2, 5, 0, 0))]);
  });

  it('TC-R1-04-53 (candidate released) a false candidate with the same version is removed', async () => {
    await sw.stateB1();
    await setColumn(DRIVE_A, 'A-0003', 'candidate_id', null);
    await copy();
    expect(rowOf(await sw.summaryRows(), 'drive_a', 3)).toMatchObject({
      candidate_id: null,
      version: 2,
    });
    await asAdmin((admin) =>
      admin.query(
        "update candidate_summary set candidate_id = 'cand-0003' where drive_code = 'drive_a' and application_id = 3",
      ),
    );
    const changes = await summaryChanges();

    const { result } = await rebuild({ driveCode: 'drive_a' });

    expect(result.entries).toEqual([rebuilt('drive_a', counts(6, 1, 5, 0, 0))]);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 3)).toMatchObject({
      candidate_id: null,
      version: 2,
    });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const added = (await summaryChanges()).slice(changes.length);
    expect(
      added.map((c) => [
        c.operation,
        c.application_id,
        c.old_row?.candidate_id,
        c.new_row?.candidate_id,
        c.old_row?.version,
        c.new_row?.version,
      ]),
    ).toEqual([['UPDATE', 3, 'cand-0003', null, 2, 2]]);

    // The same row again: it is equal now, so the rebuild does not write it.
    const second = await rebuild({ driveCode: 'drive_a' });

    expect(second.result.entries).toEqual([rebuilt('drive_a', counts(6, 0, 6, 0, 0))]);
    expect(await summaryChanges()).toHaveLength(changes.length + 1);
  });

  it('TC-R1-04-54 the rebuild does not lower a version', async () => {
    await sw.stateB1();
    await asAdmin((admin) =>
      admin.query(
        "update candidate_summary set version = 9, payment_state = 'x' where drive_code = 'drive_a' and application_id = 1",
      ),
    );
    const rows = await sw.summaryRows();
    const changes = await summaryChanges();

    const { result } = await rebuild();

    expect(entryOf(result, 'drive_a')).toEqual(rebuilt('drive_a', counts(6, 0, 5, 1, 0)));
    expect(entryOf(result, 'drive_b')).toEqual(rebuilt('drive_b', counts(2, 0, 2, 0, 0)));
    expect(rowOf(await sw.summaryRows(), 'drive_a', 1)).toEqual(rowOf(rows, 'drive_a', 1));
    expect(rowOf(rows, 'drive_a', 1)).toMatchObject({ version: 9, payment_state: 'x' });
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await summaryChanges()).toEqual(changes);
    expect(await events(CENTRAL, ACTION)).toEqual([
      rebuildEvent('drive_a', counts(6, 0, 5, 1, 0)),
      rebuildEvent('drive_b', counts(2, 0, 2, 0, 0)),
    ]);
  });

  it('TC-R1-04-55 the rebuild is safe while the copy runs', async () => {
    await sw.stateB1();
    const read = signal();
    const go = signal();
    let calls = 0;
    const started = start(
      { driveCode: 'drive_a' },
      {
        hooks: {
          async afterDriveRead() {
            calls += 1;
            if (calls > 1) return;
            read.release();
            await go.promise;
          },
        },
      },
    );
    await read.promise;
    await setColumn(DRIVE_A, 'A-0002', 'payment_state', 'paid');
    const copyResult = await copy();
    expect(copyResult.entries).toEqual([copied('drive_a', 1, 1), copied('drive_b', 0, 0)]);
    go.release();

    const result = await started.done;

    expect(result.entries).toEqual([rebuilt('drive_a', counts(6, 0, 5, 1, 0))]);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 2)).toMatchObject({
      version: 2,
      payment_state: 'paid',
    });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await versionDowns()).toBe(0);
    expect(await events(CENTRAL, ACTION)).toEqual([rebuildEvent('drive_a', counts(6, 0, 5, 1, 0))]);
    // The only new summary change is the copy of version 2.
    const rebuiltChanges = (await summaryChanges()).filter((c) => c.actor_id === 'summary-rebuild');
    expect(rebuiltChanges).toEqual([]);
  });

  it('TC-R1-04-55 (candidate moved, lost release) the rebuild clears the candidate of the other row', async () => {
    await sw.stateB1();
    await moveLostRelease();
    const changes = await summaryChanges();

    const { result } = await rebuild({ driveCode: 'drive_a' }, { batchSize: 1 });

    expect(result.entries).toEqual([rebuilt('drive_a', counts(6, 2, 4, 0, 0))]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 1)).toMatchObject({ candidate_id: 'cand-0002', version: 2 });
    expect(rowOf(rows, 'drive_a', 2)).toMatchObject({
      candidate_id: null,
      payment_state: 'paid',
      version: 2,
    });
    // The clear of application 2 (the version stays), the upsert of application 1, then the
    // upsert of application 2 (no candidate) in the next batch.
    const added = (await summaryChanges()).slice(changes.length);
    expect(added.map(changeOf)).toEqual([
      ['UPDATE', 2, 'cand-0002', null, 1, 1, 'summary-rebuild'],
      ['UPDATE', 1, 'cand-0001', 'cand-0002', 1, 2, 'summary-rebuild'],
      ['UPDATE', 2, null, null, 1, 2, 'summary-rebuild'],
    ]);
    expect((await events(CENTRAL, ACTION)).map((e) => e.new_value)).toEqual([
      counts(1, 1, 0, 0, 0),
      counts(1, 1, 0, 0, 0),
      ...Array.from({ length: 4 }, () => counts(1, 0, 1, 0, 0)),
    ]);
  });

  it('TC-R1-04-55 (candidate swap) a swap of 2 candidates in 2 batches', async () => {
    await sw.stateB1();
    await sw.change(DRIVE_A, 'A-0001', async (trx) => {
      await sql`update application set candidate_id = null
        where application_no = 'A-0001'`.execute(trx);
      await sql`update application set candidate_id = 'cand-0001'
        where application_no = 'A-0002'`.execute(trx);
      await sql`update application set candidate_id = 'cand-0002'
        where application_no = 'A-0001'`.execute(trx);
    });
    const changes = await summaryChanges();

    const { result } = await rebuild({ driveCode: 'drive_a' }, { batchSize: 1 });

    expect(result.entries).toEqual([rebuilt('drive_a', counts(6, 2, 4, 0, 0))]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const added = (await summaryChanges()).slice(changes.length);
    expect(added.map(changeOf)).toEqual([
      ['UPDATE', 2, 'cand-0002', null, 1, 1, 'summary-rebuild'],
      ['UPDATE', 1, 'cand-0001', 'cand-0002', 1, 3, 'summary-rebuild'],
      ['UPDATE', 2, null, 'cand-0001', 1, 2, 'summary-rebuild'],
    ]);
  });

  it('TC-R1-04-55 (candidate moved, stale read) an old drive row does not clear a newer candidate', async () => {
    await sw.stateB1();
    const read = signal();
    const go = signal();
    let calls = 0;
    const started = start(
      { driveCode: 'drive_a' },
      {
        batchSize: 1,
        hooks: {
          async afterDriveRead() {
            calls += 1;
            if (calls > 1) return;
            read.release();
            await go.promise;
          },
        },
      },
    );
    // The rebuild has read A-0001 with cand-0001 (version 1). Then cand-0001 moves to A-0007, and
    // the copy writes the change.
    await read.promise;
    await sw.change(DRIVE_A, 'A-0001', async (trx) => {
      await sql`update application set candidate_id = null
        where application_no = 'A-0001'`.execute(trx);
    });
    await insertApplications(sw.change, DRIVE_A, [application('A-0007', 'cand-0001')]);
    expect((await copy()).entries).toEqual([copied('drive_a', 2, 2), copied('drive_b', 0, 0)]);
    const changes = await summaryChanges();
    go.release();

    const result = await started.done;

    expect(result.entries).toEqual([rebuilt('drive_a', counts(7, 0, 6, 1, 0))]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(rowOf(await sw.summaryRows(), 'drive_a', 7)).toMatchObject({
      candidate_id: 'cand-0001',
    });
    expect(await summaryChanges()).toEqual(changes);
  });

  it('TC-R1-04-55 (stale read after a release) an old drive row does not undo a release that had no summary row', async () => {
    await sw.stateB1();
    // A-0007 with cand-0007 (version 1), not copied yet.
    await insertApplications(sw.change, DRIVE_A, [application('A-0007', 'cand-0007')]);
    const read = signal();
    const go = signal();
    let reads = 0;
    let writes = 0;
    // Batch size 1: the batch 7 is A-0007. The rebuild waits after it reads that batch.
    const started = start(
      { driveCode: 'drive_a' },
      {
        batchSize: 1,
        hooks: {
          async afterDriveRead() {
            reads += 1;
            if (reads !== 7) return;
            read.release();
            await go.promise;
          },
          beforeCentralWrite() {
            writes += 1;
            return Promise.resolve();
          },
        },
      },
    );
    // The rebuild has read A-0007 with cand-0007 (version 1), and has not written it. Then, in 1
    // change, A-0007 loses cand-0007 (version 2) and A-0001 gets it (version 2). The copy keeps
    // version 2 of A-0007: there is no summary row of A-0007 yet, so the copy inserts 1 with
    // candidate_id null (lead ruling of the item gate R1-04, finding 1). It marks the 3 outbox
    // rows.
    await read.promise;
    expect(writes).toBe(6);
    await sw.change(DRIVE_A, 'A-0007', async (trx) => {
      await sql`update application set candidate_id = null
        where application_no = 'A-0007'`.execute(trx);
      await sql`update application set candidate_id = 'cand-0007'
        where application_no = 'A-0001'`.execute(trx);
    });
    const copyResult = await copy();
    const changes = await summaryChanges();
    go.release();

    const result = await started.done;

    // The rebuild then writes its old row of A-0007: the summary row has a higher version. It
    // does not take cand-0007 from A-0001, and writes no row.
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 7)).toMatchObject({ candidate_id: null, version: 2 });
    expect(rowOf(rows, 'drive_a', 1)).toMatchObject({ candidate_id: 'cand-0007', version: 2 });
    // No other row lost its candidate: A-0007 is the only row without a candidate.
    expect(rows.filter((r) => r.drive_code === 'drive_a' && r.candidate_id === null)).toEqual([
      expect.objectContaining({ application_id: 7 }),
    ]);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await summaryChanges()).toEqual(changes);
    expect(copyResult.entries).toEqual([copied('drive_a', 3, 2), copied('drive_b', 0, 0)]);
    expect(writes).toBe(7);
    expect(result.entries).toEqual([rebuilt('drive_a', counts(7, 0, 6, 1, 0))]);
    expect(await versionDowns()).toBe(0);
  });

  it('TC-R1-04-56 rebuild, copy and updates at the same time', async () => {
    await sw.stateB();
    await manyApplications(DRIVE_A, 1001, 200);
    await copy();
    const next = generator(7);
    const plans = Array.from({ length: 10 }, () =>
      Array.from({ length: 20 }, () => `A-${String(1001 + next(200))}`),
    );
    const sessions = plans.map(async (plan, session) => {
      const db = world.appDb(DRIVE_A, 1);
      for (const [i, applicationNo] of plan.entries()) {
        await withAudit(db, { ...CTX_C, objectId: applicationNo }, async (trx) => {
          await sql`update application set payment_state = ${`s${String(session)}-${String(i)}`}
            where application_no = ${applicationNo}`.execute(trx);
        });
      }
    });

    const rebuilding = rebuild();
    const settled = await Promise.allSettled([rebuilding, copy(), ...sessions]);

    expect(settled.filter((s) => s.status === 'rejected')).toEqual([]);
    const { result } = await rebuilding;
    expect(entryOf(result, 'drive_a')).toMatchObject({
      status: 'rebuilt',
      read: 200,
      skipped: 0,
    });
    await copy();
    expect(await summaryCount('drive_a')).toBe(200);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await versionDowns()).toBe(0);
    // Each update has its audit row: 200 inserts and 200 updates with the action of CTX_C.
    expect(await events(DRIVE_A, CTX_C.action)).toHaveLength(400);
    // drive_b has no application: a drive with no row writes no audit row of the rebuild.
    expect((await events(CENTRAL, ACTION)).map((e) => e.object_id)).toEqual(['drive_a']);
    expect(entryOf(result, 'drive_b')).toEqual(rebuilt('drive_b', counts(0, 0, 0, 0, 0)));
  }, 300_000);

  describe('TC-R1-04-57 the rebuild of 1 drive, and the bad drive codes', () => {
    beforeAll(async () => {
      await sw.stateB1();
      await addUnreadyDrives(world);
      await asAdmin((admin) =>
        admin.query(
          "update candidate_summary set payment_state = 'x' where drive_code = 'drive_b' and application_id = 2",
        ),
      );
    });

    it('TC-R1-04-57 the rebuild of drive_a changes only drive_a', async () => {
      const { result } = await rebuild({ driveCode: 'drive_a' });

      expect(result).toEqual({ entries: [rebuilt('drive_a', counts(6, 0, 6, 0, 0))] });
      expect(rowOf(await sw.summaryRows(), 'drive_b', 2)).toMatchObject({ payment_state: 'x' });
      expect((await events(CENTRAL, ACTION)).map((e) => e.object_id)).toEqual(['drive_a']);
      expect(
        (await events(CENTRAL, STATISTICS_ACTION)).map((e) => [e.object_id, e.actor_id]),
      ).toEqual([['drive_a', 'summary-rebuild']]);
    });

    it.each([
      ['drive_zz', 'drive_not_found'],
      ['', 'invalid_drive_code'],
      ['Drive_A', 'invalid_drive_code'],
      ['drive_a; drop table candidate_summary', 'invalid_drive_code'],
      ['ড্রাইভ', 'invalid_drive_code'],
      ['drive_c1', 'drive_not_ready'],
    ])('TC-R1-04-57 the drive code %j gives %s', async (driveCode, code) => {
      const audit = await auditCounts(world);
      const tables = await centralTables();
      const log = recordingLogger();

      const error = await rejection(
        runSummaryRebuild({ centralDatabaseUrl: world.appUrl, logger: log.logger }, { driveCode }),
      );

      expect(error).toBeInstanceOf(SummaryError);
      expect(error).toMatchObject({ code });
      expect(await centralTables()).toEqual(tables);
      expect((await auditCounts(world))[CENTRAL]).toEqual(audit[CENTRAL]);
      const regclass = await withAdmin(world, CENTRAL, async (client) => {
        const found = await client.query<{ name: string | null }>(
          "select to_regclass('public.candidate_summary')::text as name",
        );
        return found.rows[0]?.name;
      });
      expect(regclass).toBe('candidate_summary');
      expect(levelOf(log.lines, 'error')).toEqual([]);
      if (code === 'invalid_drive_code') {
        // Before any connection: a central database that does not answer gives the same error.
        const dead = await rejection(
          runSummaryRebuild(
            { centralDatabaseUrl: await deadCentralUrl(), logger: log.logger },
            { driveCode },
          ),
        );
        expect(dead).toMatchObject({ code: 'invalid_drive_code' });
      }
    });

    it('TC-R1-04-57 (all drives) a drive that is not ready is skipped', async () => {
      const changes = await summaryChanges();

      const { result, lines } = await rebuild();

      expect(result.entries).toEqual([
        rebuilt('drive_a', counts(6, 0, 6, 0, 0)),
        rebuilt('drive_b', counts(2, 1, 1, 0, 0)),
        zero('drive_c1', 'skipped'),
        zero('drive_f1', 'skipped'),
      ]);
      expect(rowOf(await sw.summaryRows(), 'drive_b', 2)).toMatchObject({ payment_state: 'paid' });
      const added = (await summaryChanges()).slice(changes.length);
      expect(
        added.map((c) => [c.operation, c.drive_code, c.old_row?.payment_state, c.actor_id]),
      ).toEqual([['UPDATE', 'drive_b', 'x', 'summary-rebuild']]);
      expect(levelOf(lines, 'error')).toEqual([]);
      expect(levelOf(lines, 'info')[0]?.fields).toMatchObject({ drivesSkipped: 2 });
    });
  });

  it('TC-R1-04-58 a drive server that is stopped', async () => {
    const s2 = await startSecondServer();
    try {
      await bootstrapRoles(s2.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });
      await sw.stateB1();
      await createDriveDatabase(
        { code: 'drive_big', host: s2.host, port: s2.port },
        { url: world.migratorUrl },
      );
      const url = new URL(s2.adminUrl);
      url.username = 'prb_app';
      url.password = APP_PASSWORD;
      url.pathname = `/${driveDb('drive_big')}`;
      const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
      pool.on('error', () => undefined);
      const big = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
      try {
        await insertApplications(
          (_database, objectId, fn) => withAudit(big, { ...CTX_C, objectId }, fn),
          driveDb('drive_big'),
          ['C-0001', 'C-0002', 'C-0003'].map((no, i) => application(no, `cand-200${String(i)}`)),
        );
      } finally {
        await big.destroy();
      }
      await copy();
      const bigRows = (await sw.summaryRows()).filter((r) => r.drive_code === 'drive_big');
      expect(bigRows).toHaveLength(3);
      const changes = await summaryChanges();
      await s2.stop();

      const first = await rebuild();

      expect(first.result.entries).toEqual([
        rebuilt('drive_a', counts(6, 0, 6, 0, 0)),
        rebuilt('drive_b', counts(2, 0, 2, 0, 0)),
        zero('drive_big', 'unavailable'),
      ]);
      expect((await sw.summaryRows()).filter((r) => r.drive_code === 'drive_big')).toEqual(bigRows);
      expect(await summaryChanges()).toEqual(changes);
      expect((await events(CENTRAL, ACTION)).map((e) => e.object_id)).toEqual([
        'drive_a',
        'drive_b',
      ]);
      const errors = levelOf(first.lines, 'error');
      expect(errors.map((line) => line.fields)).toEqual([
        { event: 'summary_drive_unavailable', job: 'summary-rebuild', drive: 'drive_big' },
      ]);
      expect(levelOf(first.lines, 'info')[0]?.fields).toMatchObject({
        event: 'summary_rebuild_run',
        drivesUnavailable: 1,
      });
      // TC-R1-04-69: no secret and no URL in the lines and the result.
      expectNoText([first.lines, first.result], [APP_PASSWORD, 'postgres://']);

      const second = await rebuild({ driveCode: 'drive_big' });

      expect(second.result.entries).toEqual([zero('drive_big', 'unavailable')]);
      expectNoText([second.lines, second.result], [APP_PASSWORD, 'postgres://']);
    } finally {
      await s2.remove();
    }
  }, 180_000);

  it('TC-R1-04-59 2 rebuild runs change no summary row', async () => {
    await sw.stateB1();
    const changes = await summaryChanges();

    for (const round of [1, 2]) {
      const before = await auditCounts(world);
      const statisticsBefore = await statisticChanges();

      const { result } = await rebuild();

      expect(result.entries).toEqual([
        rebuilt('drive_a', counts(6, 0, 6, 0, 0)),
        rebuilt('drive_b', counts(2, 0, 2, 0, 0)),
      ]);
      expect(await summaryChanges()).toEqual(changes);
      const rebuildEvents = await events(CENTRAL, ACTION);
      expect(rebuildEvents).toHaveLength(2 * round);
      expect(rebuildEvents.slice(-2)).toEqual([
        rebuildEvent('drive_a', counts(6, 0, 6, 0, 0)),
        rebuildEvent('drive_b', counts(2, 0, 2, 0, 0)),
      ]);
      const statisticEvents = await events(CENTRAL, STATISTICS_ACTION);
      expect(statisticEvents).toHaveLength(2 * round);
      expect(statisticEvents.slice(-2).map((e) => [e.object_id, e.actor_id])).toEqual([
        ['drive_a', 'summary-rebuild'],
        ['drive_b', 'summary-rebuild'],
      ]);
      const added = (await statisticChanges()).slice(statisticsBefore.length);
      expect(changeCounts(added)).toEqual(
        round === 1
          ? {
              'drive_statistic INSERT drive_a summary-rebuild': 4,
              'drive_statistic INSERT drive_b summary-rebuild': 1,
              'drive_statistic_run INSERT drive_a summary-rebuild': 1,
              'drive_statistic_run INSERT drive_b summary-rebuild': 1,
            }
          : {
              'drive_statistic_run UPDATE drive_a summary-rebuild': 1,
              'drive_statistic_run UPDATE drive_b summary-rebuild': 1,
            },
      );
      const after = await auditCounts(world);
      expect(after[CENTRAL]).toEqual({
        event: (before[CENTRAL]?.event ?? 0) + 4,
        change: (before[CENTRAL]?.change ?? 0) + (round === 1 ? 7 : 2),
      });
      expect(after[DRIVE_A]).toEqual(before[DRIVE_A]);
      expect(after[DRIVE_B]).toEqual(before[DRIVE_B]);
    }
  });

  // Item plan L6: a summary row whose application is gone (deleted with the triggers off, so no
  // outbox row) is marked deleted by the rebuild. The version stays.
  it('TC-R1-04-76 the rebuild marks a summary row that has no application', async () => {
    await sw.stateB1();
    const driveBefore = await auditCounts(world);
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query("delete from application where application_no = 'A-0003'");
    });
    expect(await auditCounts(world)).toEqual(driveBefore);
    const rowsBefore = await sw.summaryRows();
    const changes = await summaryChanges();
    const eventsBefore = await events(CENTRAL, ACTION);

    const first = await rebuild({ driveCode: 'drive_a' });

    expect(first.result.entries).toEqual([rebuilt('drive_a', counts(5, 0, 5, 0, 0), 1)]);
    const rows = await sw.summaryRows();
    expect(rowOf(rows, 'drive_a', 3)).toEqual({
      ...rowOf(rowsBefore, 'drive_a', 3),
      candidate_id: null,
      deleted: true,
      copied_at: expect.any(String) as unknown,
    });
    const others = (list: SummaryRow[]): SummaryRow[] =>
      list.filter((r) => !(r.drive_code === 'drive_a' && r.application_id === 3));
    expect(others(rows)).toEqual(others(rowsBefore));
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    const added = (await summaryChanges()).slice(changes.length);
    expect(added.map(changeOf)).toEqual([
      ['UPDATE', 3, 'cand-0003', null, 1, 1, 'summary-rebuild'],
    ]);
    expect(added[0]).toMatchObject({
      drive_code: 'drive_a',
      db_user: 'prb_app',
      actor_role: 'system',
      old_row: { deleted: false },
      new_row: { deleted: true },
    });
    expect((await events(CENTRAL, ACTION)).slice(eventsBefore.length)).toEqual([
      rebuildEvent('drive_a', counts(5, 0, 5, 0, 0)),
      { ...rebuildEvent('drive_a', counts(0, 0, 0, 0, 0)), new_value: { deleted: 1 } },
    ]);
    const info = levelOf(first.lines, 'info');
    expect(info[0]?.fields).toMatchObject({ event: 'summary_rebuild_run', deleted: 1 });
    expect(levelOf(first.lines, 'error')).toEqual([]);
    const marked = await summaryChanges();
    const markedEvents = await events(CENTRAL, ACTION);

    const second = await rebuild({ driveCode: 'drive_a' });

    expect(second.result.entries).toEqual([rebuilt('drive_a', counts(5, 0, 5, 0, 0), 0)]);
    expect(await sw.summaryRows()).toEqual(rows);
    expect(await summaryChanges()).toEqual(marked);
    expect((await events(CENTRAL, ACTION)).slice(markedEvents.length)).toEqual([
      rebuildEvent('drive_a', counts(5, 0, 5, 0, 0)),
    ]);
    expect(levelOf(second.lines, 'info')[0]?.fields).toMatchObject({ deleted: 0 });
  });

  describe('TC-R1-04-60 the batch boundary', () => {
    it('TC-R1-04-60 1001 applications are 2 batches', async () => {
      await sw.stateB();
      await manyApplications(DRIVE_A, 5001, 1001);

      const { result } = await rebuild({ driveCode: 'drive_a' });

      expect(result.entries).toEqual([rebuilt('drive_a', counts(1001, 1001, 0, 0, 0))]);
      expect(await summaryCount('drive_a')).toBe(1001);
      expect(await sw.summaryMismatches('drive_a')).toBe(0);
      expect(await events(CENTRAL, ACTION)).toEqual([
        rebuildEvent('drive_a', counts(1000, 1000, 0, 0, 0)),
        rebuildEvent('drive_a', counts(1, 1, 0, 0, 0)),
      ]);
      expect(
        (await summaryChanges()).filter(
          (c) => c.operation === 'INSERT' && c.actor_id === 'summary-rebuild',
        ),
      ).toHaveLength(1001);
    }, 120_000);

    it('TC-R1-04-60 exactly 1000 applications are 1 batch', async () => {
      await sw.stateB();
      await manyApplications(DRIVE_A, 5001, 1000);

      const { result } = await rebuild({ driveCode: 'drive_a' });

      expect(result.entries).toEqual([rebuilt('drive_a', counts(1000, 1000, 0, 0, 0))]);
      expect(await events(CENTRAL, ACTION)).toEqual([
        rebuildEvent('drive_a', counts(1000, 1000, 0, 0, 0)),
      ]);
    }, 120_000);
  });

  it('TC-R1-04-61 the rebuild makes the drive statistics again', async () => {
    await sw.stateB1();
    await statistics();
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query("delete from drive_statistic where drive_code = 'drive_a'");
      await admin.query(
        "update drive_statistic set application_count = 99 where drive_code = 'drive_b'",
      );
    });
    const statisticsBefore = await statisticChanges();
    const eventsBefore = await events(CENTRAL, STATISTICS_ACTION);

    await rebuild();

    await expectStatisticsOf39();
    const added = (await events(CENTRAL, STATISTICS_ACTION)).slice(eventsBefore.length);
    expect(added.map((e) => [e.object_id, e.actor_id, e.new_value])).toEqual([
      [
        'drive_a',
        'summary-rebuild',
        { applications: 6, groups: 4, inserted: 4, updated: 0, deleted: 0 },
      ],
      [
        'drive_b',
        'summary-rebuild',
        { applications: 2, groups: 1, inserted: 0, updated: 1, deleted: 0 },
      ],
    ]);
    expect(changeCounts((await statisticChanges()).slice(statisticsBefore.length))).toEqual({
      'drive_statistic INSERT drive_a summary-rebuild': 4,
      'drive_statistic UPDATE drive_b summary-rebuild': 1,
      'drive_statistic_run UPDATE drive_a summary-rebuild': 1,
      'drive_statistic_run UPDATE drive_b summary-rebuild': 1,
    });
  });

  it('TC-R1-04-63 no job changes an application', async () => {
    await stateBF();
    const applications = [await applicationRows(DRIVE_A), await applicationRows(DRIVE_B)];
    const lastIds = await Promise.all(
      [DRIVE_A, DRIVE_B].map((database) =>
        withAdmin(world, database, async (client) => {
          const found = await client.query<{ id: number }>(
            'select coalesce(max(id), 0)::int as id from audit_change',
          );
          return found.rows[0]?.id ?? 0;
        }),
      ),
    );

    await copy();
    await statistics();
    await rebuild();

    expect([await applicationRows(DRIVE_A), await applicationRows(DRIVE_B)]).toEqual(applications);
    for (const [index, database] of [DRIVE_A, DRIVE_B].entries()) {
      const jobChanges = await withAdmin(world, database, async (client) => {
        const found = await client.query<{
          table_name: string;
          operation: string;
          actor_id: string;
          only_mark: boolean;
        }>(
          "select table_name, operation, actor_id, (old_row - 'processed_at') = (new_row - 'processed_at') and old_row->'processed_at' is distinct from new_row->'processed_at' as only_mark from audit_change where id > $1 and actor_id = any($2::text[]) order by id",
          [lastIds[index], JOB_ACTORS],
        );
        return found.rows;
      });
      expect(jobChanges).toHaveLength(index === 0 ? 6 : 2);
      for (const c of jobChanges) {
        expect(c).toEqual({
          table_name: 'summary_outbox',
          operation: 'UPDATE',
          actor_id: 'summary-copy',
          only_mark: true,
        });
      }
      const applicationChanges = await withAdmin(world, database, async (client) => {
        const found = await client.query<{ n: number }>(
          "select count(*)::int as n from audit_change where id > $1 and table_name = 'application' and actor_id = any($2::text[])",
          [lastIds[index], JOB_ACTORS],
        );
        return found.rows[0]?.n ?? -1;
      });
      expect(applicationChanges).toBe(0);
    }
  });

  it('TC-R1-04-04 (rebuild) a row from before R1-04 is skipped', async () => {
    await world.stateP();
    await withAudit(world.appDb(DRIVE_A), { ...CTX_C, objectId: 'A-0001' }, async (trx) => {
      await sql`insert into application (application_no, name)
        values (${'A-0001'}, ${'Rahim Sk'})`.execute(trx);
    });
    expect(await migrateCentral({ url: world.migratorUrl })).toEqual({
      applied: [
        '0003_outbox_summary',
        '0004_notification_log',
        '0005_audit_delete_guard',
        '0006_audit_anchor',
        '0006_audit_redaction',
        '0007_candidate_account',
        '0008_candidate_profile',
        '0008_drive_config_version',
        STAFF_ACCOUNT_MIGRATION,
        '0010_duplicate_check',
        '0011_candidate_unlink',
        '0012_drive_config_publish',
        '0013_audit_read_index',
        '0017_summary_draft',
        '0019_candidate_link_reason',
        '0023_drive_config_withdraw',
        '0024_profile_legacy_fields',
        '0025_hold_check_work',
        '0026_summary_application_no_index',
        '0029_audit_anchor_run',
        '0030_profile_residence_state',
        '0031_contact_request',
        '0032_admin_login',
        '0033_notification_text',
        '0034_master_manage',
        '0035_staff_disabled_requests',
        '0036_candidate_staff_lock',
        '0037_drive_config_draft',
        '0038_drive_config_record',
        '0039_summary_edit_count',
        '0040_drive_official_pdf',
        '0041_profile_obc_community',
        '0042_account_identity_change',
        '0044_recheck_run',
        '0045_read_role_summary',
      ],
    });
    expect(await migrateAllDrives({ url: world.migratorUrl })).toMatchObject({ status: 'ok' });

    const { result } = await rebuild();

    // The row has summary_version 0: the rebuild skips it. Lead ruling of the item gate R1-04
    // (finding 1): skipped is now only a row with summary_version 0 (not because it has no
    // candidate).
    expect(result.entries).toEqual([rebuilt('drive_a', counts(1, 0, 0, 0, 1))]);
    expect(await sw.summaryRows()).toEqual([]);
    expect(await events(CENTRAL, ACTION)).toEqual([rebuildEvent('drive_a', counts(1, 0, 0, 0, 1))]);
    expect(await summaryChanges()).toEqual([]);
  });

  it('TC-R1-04-35 (rebuild) the rebuild after the copy changes nothing', async () => {
    await sw.stateB();
    await insertApplications(sw.change, DRIVE_A, [
      { ...application('আ-০০০১', 'cand-3001'), state: 'জমা' },
      application(`A-${'9'.repeat(998)}`, 'cand-3002'),
      application("x'); drop table candidate_summary; --", 'cand-3003'),
    ]);
    await copy();
    const rows = await sw.summaryRows();
    const changes = await summaryChanges();

    const { result } = await rebuild();

    expect(entryOf(result, 'drive_a')).toEqual(rebuilt('drive_a', counts(3, 0, 3, 0, 0)));
    const table = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ name: string | null }>(
        "select to_regclass('public.candidate_summary')::text as name",
      );
      return found.rows[0]?.name;
    });
    expect(table).toBe('candidate_summary');
    expect(await sw.summaryRows()).toEqual(rows);
    expect(rows).toHaveLength(3);
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
    expect(await summaryChanges()).toEqual(changes);
    expect((await events(CENTRAL, ACTION))[0]).toEqual(
      rebuildEvent('drive_a', counts(3, 0, 3, 0, 0)),
    );
  });
});
