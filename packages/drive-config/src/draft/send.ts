// The send of a draft to the recorder, its cancel and the read of its state (R1-108), for the
// prb_admin login. As in `store.ts`, the write functions take a transaction of withAudit, and a
// refusal is a result. Lock order: the draft row first, then the request row (0038).
import { encodeUtf8, sha256Hex } from '@prb/drives';
import type { AreaCodes } from '@prb/drives';
import { sql } from 'kysely';
import type { Db, Trx } from '../publish/types.js';
import type { DriveState } from '../tables.js';
import { checkDraft } from './check.js';
import { DRAFT_LIMITS, lockDraft, lockedFiles, presentDraft, refuse } from './store.js';
import type { DraftOutcome, DraftRow } from './store.js';
import type { DraftState, RequestState, ResultCode } from './types.js';

/** 1 request to record a draft. The reason is not in it. */
export interface SendView {
  id: string;
  state: RequestState;
  version: number;
  requestedBy: string;
  requestedAt: Date;
  finishedAt: Date | null;
  resultCode: ResultCode | null;
  expectedVersion: number | null;
  /** The version is in the table with the content of the request: nobody can cancel the send. */
  versionStored: boolean;
}

function hashOf(text: string): string {
  return sha256Hex(encodeUtf8(text));
}

/** The sends of 1 person in the last 24 hours. A cancelled one counts (R29). */
async function sendsOfDay(trx: Trx, actorId: string): Promise<number> {
  const result = await sql<{ n: number }>`select count(*)::int as n from drive_config_record_request
    where requested_by = ${actorId} and requested_at > now() - interval '24 hours'`.execute(trx);
  return result.rows[0]?.n ?? 0;
}

/**
 * Sends an open draft that passes the check. Only the state of the draft changes (R10). The request
 * has the hashes of the 3 checked texts, so the recorder finds a later change.
 */
export async function sendDraft(
  trx: Trx,
  input: { id: string; revision: number; actorId: string; reason: string; areaCodes: AreaCodes },
  limits: { sendsPerDay: number } = DRAFT_LIMITS,
): Promise<DraftOutcome<{ requestId: string; draft: DraftRow; contentHash: string }>> {
  const { id, revision, actorId, reason, areaCodes } = input;
  const locked = await lockDraft(trx, id, revision);
  if (!locked.ok) {
    return locked;
  }
  // Before the check: a person above the limit makes no work.
  if ((await sendsOfDay(trx, actorId)) >= limits.sendsPerDay) {
    return refuse('config_draft_send_limit');
  }
  const { driveCode, version, config } = locked.before;
  const { candidates, openPoints, source } = await lockedFiles(trx, id);
  const { status, contentHash } = checkDraft({
    driveCode,
    version,
    config,
    candidates,
    openPoints,
    areaCodes,
    source,
  });
  if (status !== 'passed' || contentHash === null) {
    return refuse('config_draft_not_passed');
  }
  // The request first, then the state: the guard of the draft reads the request.
  const added = await sql<{ id: string }>`insert into drive_config_record_request (draft_id,
      drive_code, version, draft_revision, content_hash, candidates_hash, open_points_hash,
      requested_by, reason)
    values (${id}, ${driveCode}, ${version}, ${revision}, ${contentHash}, ${hashOf(candidates)},
      ${openPoints === null ? null : hashOf(openPoints)}, ${actorId}, ${reason})
    returning id::text as id`.execute(trx);
  const requestId = added.rows[0]?.id;
  if (requestId === undefined) {
    throw new Error('draft: no request row');
  }
  await setDraftState(trx, id, 'sent');
  const { draft } = await presentDraft(trx, id);
  return { ok: true, requestId, draft, contentHash };
}

/** Changes only the state of a draft that this transaction locked. */
async function setDraftState(trx: Trx, id: string, state: DraftState): Promise<void> {
  await sql`update drive_config_draft set state = ${state} where id = ${id}`.execute(trx);
}

/**
 * Cancels the named request while it waits, and opens the draft again. The page names the request,
 * so an old page cannot cancel a newer one (R11). A request can also wait when its version is already
 * recorded, for example after a commit with an unknown result: then nobody can cancel it, because a
 * recorded version never has an open draft (R18, R31).
 */
export async function cancelSend(
  trx: Trx,
  input: { id: string; requestId: string },
): Promise<DraftOutcome<{ draft: DraftRow }>> {
  const { id, requestId } = input;
  const locked = await sql<{
    state: DraftState;
  }>`select state from drive_config_draft where id = ${id} for update`.execute(trx);
  const row = locked.rows[0];
  if (row === undefined) {
    return refuse('config_draft_not_found');
  }
  if (row.state !== 'sent') {
    return refuse('config_draft_send_closed');
  }
  // The lock first: a read that waited for a claim or for a commit finds the state after it. The
  // version has an own statement, so it sees each commit before the lock.
  const waiting = await sql`select 1 from drive_config_record_request
    where id = ${requestId} and draft_id = ${id} and state = 'queued' for update`.execute(trx);
  if (waiting.rows.length === 0) {
    return refuse('config_draft_send_closed');
  }
  const stored = await sql`select 1 from drive_config_record_request r
    join drive_config_version v on v.drive_code = r.drive_code and v.version = r.version
      and v.content_hash = r.content_hash
    where r.id = ${requestId}`.execute(trx);
  if (stored.rows.length > 0) {
    return refuse('config_draft_send_closed');
  }
  // A trigger sets the end time.
  await sql`update drive_config_record_request set state = 'cancelled'
    where id = ${requestId}`.execute(trx);
  await setDraftState(trx, id, 'open');
  const { draft } = await presentDraft(trx, id);
  return { ok: true, draft };
}

interface SendColumns {
  drive_state: DriveState | null;
  highest: number | null;
  id: string | null;
  state: RequestState;
  version: number;
  requested_by: string;
  requested_at: Date;
  finished_at: Date | null;
  result_code: ResultCode | null;
  expected_version: number | null;
  version_stored: boolean;
}

/**
 * The newest request of a draft, the state of its drive database, and the version of the drive that
 * the draft does not contain (`newerVersion`).
 */
export async function readSend(
  db: Db,
  draft: Pick<DraftRow, 'id' | 'driveCode' | 'version' | 'state' | 'source'>,
): Promise<{
  request: SendView | null;
  database: 'none' | DriveState;
  newerVersion: number | null;
}> {
  const { id, driveCode, state, source } = draft;
  // 1 statement: the 3 values are of 1 moment. The guard of 0038 has the same order of requests.
  const result = await sql<SendColumns>`select
      (select d.state from drive_database d where d.drive_code = ${driveCode}) as drive_state,
      (select max(v.version) from drive_config_version v where v.drive_code = ${driveCode})
        as highest,
      r.id::text as id, r.state, r.version, r.requested_by::text as requested_by, r.requested_at,
      r.finished_at, r.result_code, r.expected_version,
      exists (select 1 from drive_config_version v where v.drive_code = r.drive_code
        and v.version = r.version and v.content_hash = r.content_hash) as version_stored
    from (select 1) one
    left join lateral (select * from drive_config_record_request q where q.draft_id = ${id}
      order by q.requested_at desc, q.id desc limit 1) r on true`.execute(db);
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error('draft: no row of the send');
  }
  const known = source.driveCode === driveCode ? source.version : 0;
  const highest = row.highest ?? 0;
  return {
    request:
      row.id === null
        ? null
        : {
            id: row.id,
            state: row.state,
            version: row.version,
            requestedBy: row.requested_by,
            requestedAt: row.requested_at,
            finishedAt: row.finished_at,
            resultCode: row.result_code,
            expectedVersion: row.expected_version,
            versionStored: row.version_stored,
          },
    database: row.drive_state ?? 'none',
    newerVersion: state !== 'recorded' && highest > known ? highest : null,
  };
}
