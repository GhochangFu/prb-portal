// The SQL of the recorder (R1-108), for the login prb_recorder. Lock order: the draft row first,
// then the request row; the claim and the insert of a version lock only the request row. The
// triggers of 0038 guard each state again. The claimed `attempts` value is the fence: a run writes
// only while the request has this value and the state `running`.
import { withAudit, withAuditContext } from '@prb/audit';
import { DRIVE_LIMITS } from '@prb/drives';
import { sql } from 'kysely';
import type { Kysely, Transaction } from 'kysely';
import type { SourceTexts } from '../draft/results.js';
import { LOCK_KEY } from '../record-version.js';
import type { CentralTables, DraftState, ResultCode } from '../tables.js';

type Db = Kysely<CentralTables>;
type Trx = Transaction<CentralTables>;

/** A request that this run claimed. `attempts` is the fence. */
export interface ClaimedRequest {
  id: string;
  draftId: string;
  driveCode: string;
  version: number;
  draftRevision: number;
  contentHash: string;
  candidatesHash: string;
  openPointsHash: string | null;
  /** The staff ID of the sender. */
  requestedBy: string;
  reason: string;
  attempts: number;
}

/** Another run has the request now, or it has an end: this run writes nothing more. */
export class RequestLost extends Error {
  constructor() {
    super('the request belongs to another run');
  }
}

const SYSTEM = { actorId: null, actorRole: 'system', ip: null } as const;
const READ_COMMITTED = { isolationLevel: 'read committed' } as const;

/**
 * Claims the next request: a waiting one, or one whose run stopped 10 minutes ago. The commit comes
 * before any text is read, so a run that kills the process is counted. No audit event (R19).
 */
export function claimRequest(db: Db): Promise<ClaimedRequest | undefined> {
  return withAuditContext(
    db,
    SYSTEM,
    async (trx) => {
      const result = await sql<ClaimedRequest>`with next as materialized (
          select id from drive_config_record_request
          where (state = 'queued' and next_attempt_at <= now())
            or (state = 'running' and claimed_at < now() - interval '10 minutes')
          order by next_attempt_at, id
          for update skip locked limit 1)
        update drive_config_record_request r
        set state = 'running', attempts = r.attempts + 1, claimed_at = now()
        from next where r.id = next.id
        returning r.id::text as id, r.draft_id::text as "draftId", r.drive_code as "driveCode",
          r.version, r.draft_revision as "draftRevision", r.content_hash as "contentHash",
          r.candidates_hash as "candidatesHash", r.open_points_hash as "openPointsHash",
          r.requested_by::text as "requestedBy", r.reason, r.attempts`.execute(trx);
      return result.rows[0];
    },
    READ_COMMITTED,
  );
}

/** A fault that can end: the request waits again, longer after each try. No audit event (R19). */
export function requeueRequest(db: Db, request: ClaimedRequest): Promise<void> {
  return withAuditContext(
    db,
    { ...SYSTEM, requestId: request.id },
    async (trx) => {
      await sql`update drive_config_record_request
        set state = 'queued', next_attempt_at = now() + attempts * interval '1 minute'
        where id = ${request.id} and state = 'running' and attempts = ${request.attempts}`.execute(
        trx,
      );
    },
    READ_COMMITTED,
  );
}

/** The draft of a request. The texts are empty when 1 of them is above its limit. */
export interface RequestDraft {
  state: DraftState;
  driveCode: string;
  version: number;
  revision: number;
  sourceDrive: string;
  sourceVersion: number;
  sourceHash: string;
  /** The draft has a candidate file. */
  hasSet: boolean;
  tooLarge: boolean;
  config: string | null;
  candidates: string | null;
  openPoints: string | null;
}

/** The draft with its 3 texts, in 1 read. The sizes are checked before a text is sent. */
export async function readRequestDraft(db: Db, draftId: string): Promise<RequestDraft | undefined> {
  const { configBytes, candidateBytes, openPointBytes } = DRIVE_LIMITS;
  const result = await sql<RequestDraft>`select d.state, d.drive_code as "driveCode", d.version,
      d.revision, d.source_drive_code as "sourceDrive", d.source_version as "sourceVersion",
      d.source_content_hash as "sourceHash", t.draft_id is not null as "hasSet",
      size.large as "tooLarge",
      case when not size.large then d.config end as config,
      case when not size.large then t.candidates end as candidates,
      case when not size.large then t.open_points end as "openPoints"
    from drive_config_draft d
    left join drive_config_draft_test_set t on t.draft_id = d.id
    cross join lateral (select coalesce(octet_length(d.config) > ${configBytes}::int
      or octet_length(t.candidates) > ${candidateBytes}::int
      or octet_length(t.open_points) > ${openPointBytes}::int, false) as large) size
    where d.id = ${draftId}`.execute(db);
  return result.rows[0];
}

/**
 * The version of the request in the table: `none`, `equal` (the content and the 2 texts of the test
 * set), or `other`. A version with no test set is `other`: only the command adds the set.
 */
export async function storedVersion(
  db: Db,
  request: ClaimedRequest,
): Promise<'none' | 'equal' | 'other'> {
  const result = await sql<{ same: boolean }>`select
      v.content_hash = ${request.contentHash}::text and t.drive_code is not null
        and encode(sha256(convert_to(t.candidates, 'UTF8')), 'hex')
          = ${request.candidatesHash}::text
        and encode(sha256(convert_to(t.open_points, 'UTF8')), 'hex')
          is not distinct from ${request.openPointsHash}::text as same
    from drive_config_version v
    left join drive_config_test_set t on t.drive_code = v.drive_code and t.version = v.version
    where v.drive_code = ${request.driveCode} and v.version = ${request.version}`.execute(db);
  const row = result.rows[0];
  if (row === undefined) {
    return 'none';
  }
  return row.same ? 'equal' : 'other';
}

/** The source version of a draft with its test set. `undefined`: no version or no test set. */
export async function readSourceVersion(
  db: Db,
  source: { driveCode: string; version: number },
): Promise<(SourceTexts & { contentHash: string }) | undefined> {
  const result = await sql<SourceTexts & { contentHash: string }>`select
      v.content_hash as "contentHash", v.content, t.candidates, t.open_points as "openPoints"
    from drive_config_version v
    join drive_config_test_set t on t.drive_code = v.drive_code and t.version = v.version
    where v.drive_code = ${source.driveCode} and v.version = ${source.version}`.execute(db);
  return result.rows[0];
}

/** The lock of all records of 1 drive, as the command takes it. It ends with the connection. */
export async function lockDrive(db: Db, driveCode: string): Promise<void> {
  await sql`select set_config('lock_timeout', '120s', false)`.execute(db);
  await sql`select pg_advisory_lock(${LOCK_KEY}::int, hashtext(${driveCode}))`.execute(db);
}

export async function unlockDrive(db: Db, driveCode: string): Promise<void> {
  await sql`select pg_advisory_unlock(${LOCK_KEY}::int, hashtext(${driveCode}))`
    .execute(db)
    .catch(() => undefined);
}

/**
 * The fence in the transaction of the insert (R26): until its end, no other run can claim the
 * request or give it an end. Throws RequestLost.
 */
export async function holdRequest(trx: Trx, request: ClaimedRequest): Promise<void> {
  const result = await sql`select 1 from drive_config_record_request
    where id = ${request.id} and state = 'running' and attempts = ${request.attempts}
    for update`.execute(trx);
  if (result.rows.length === 0) {
    throw new RequestLost();
  }
}

/** The end of a request. `code` is null only for `recorded`; `expected` only for a gap. */
export type RequestEnd =
  | { state: 'recorded'; code: null; expected: null }
  | { state: 'refused' | 'failed'; code: ResultCode; expected: number | null };

/**
 * Ends the request and moves the draft, with 1 audit event that names the sender and the request.
 * Throws RequestLost when another run has the request.
 */
export async function endRequest(db: Db, request: ClaimedRequest, end: RequestEnd): Promise<void> {
  const { driveCode, version } = request;
  await withAudit(
    db,
    {
      actorId: request.requestedBy,
      actorRole: 'system',
      action:
        end.state === 'recorded'
          ? 'drive_config_draft.recorded'
          : 'drive_config_draft.record_refused',
      objectType: 'drive_config_draft',
      objectId: request.draftId,
      ip: null,
      requestId: request.id,
    },
    async (trx) => {
      const found = await sql<{ present: boolean; drive: string; version: number }>`select
          state = 'sent' and drive_code = ${driveCode} and version = ${version}
            and revision = ${request.draftRevision} as present,
          source_drive_code as drive, source_version as version
        from drive_config_draft where id = ${request.draftId} for update`.execute(trx);
      const draft = found.rows[0];
      const ended = await sql`update drive_config_record_request
        set state = ${end.state}, finished_at = clock_timestamp(), result_code = ${end.code},
          expected_version = ${end.expected}
        where id = ${request.id} and state = 'running' and attempts = ${request.attempts}
        returning id`.execute(trx);
      if (draft === undefined || ended.rows.length === 0) {
        throw new RequestLost();
      }
      // `draft_not_sent`: the draft is not the one of the request, so it does not change.
      if (draft.present) {
        await sql`update drive_config_draft
          set state = ${end.state === 'recorded' ? 'recorded' : 'open'}
          where id = ${request.draftId}`.execute(trx);
      }
      return draft;
    },
    {
      ...READ_COMMITTED,
      newValue: (draft) => ({
        driveCode,
        version,
        sourceDrive: draft.drive,
        sourceVersion: draft.version,
        resultCode: end.code,
      }),
    },
  );
}
