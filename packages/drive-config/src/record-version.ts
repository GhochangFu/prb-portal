// The insert of 1 configuration version with its test set and its audit rows (R1-108): the part that
// the command `record` and the recorder of the drafts share. Step 6 of "record steps". It makes no
// drive database, and it never imports the modules of the command.
import { withAudit } from '@prb/audit';
import { sql } from 'kysely';
import type { Kysely, Transaction } from 'kysely';
import type { CentralTables, DriveState } from './tables.js';

/**
 * The first key of the advisory lock of `record` and of the recorder; the second is
 * hashtext(<driveCode>). The keys in use: 7262 migrations (@prb/db), 7263 audit, 7264 drive
 * statistics (@prb/summary), 7265 record.
 */
export const LOCK_KEY = 7265;

/** The values of 1 version record. */
export interface Version {
  driveCode: string;
  version: number;
  contentHash: string;
  content: string;
  rulesVersion: string;
  /** The UTF-8 text of the candidate file; the table drive_config_test_set stores it. */
  candidates: string;
  /** The UTF-8 text of `open-points.json`, or `null` when the file set has none. */
  openPoints: string | null;
}

/** The state of the drive database, or `undefined` for a drive with no row. */
export async function driveState(
  db: Kysely<CentralTables>,
  driveCode: string,
): Promise<DriveState | undefined> {
  const result = await sql<{
    state: DriveState;
  }>`select state from drive_database where drive_code = ${driveCode}`.execute(db);
  return result.rows[0]?.state;
}

/**
 * Step 6: in 1 transaction, the check of the version and the insert. The trigger audit_row writes
 * the audit_change row; withAudit writes the audit_event row and gives both rows the same actor
 * context (see D3 of the plan). The role is `system` (a command-line run with the migration
 * login): nothing checks the `--actor` value until R1-29; the real login is `db_user` of the row.
 */
export async function insertVersion(
  trx: Transaction<CentralTables>,
  record: Version,
): Promise<
  { recorded: boolean; needsTestSet?: true } | { code: 'version_conflict' } | { expected: number }
> {
  const { driveCode, version, contentHash } = record;
  const found = await sql<{
    content_hash: string;
  }>`select content_hash from drive_config_version where drive_code = ${driveCode} and version = ${version}`.execute(
    trx,
  );
  const row = found.rows[0];
  if (row !== undefined) {
    if (row.content_hash !== contentHash) {
      return { code: 'version_conflict' };
    }
    // A version that an earlier run recorded without a test set gets it now (backfill).
    const stored = await sql<{
      found: number;
    }>`select 1 as found from drive_config_test_set where drive_code = ${driveCode} and version = ${version}`.execute(
      trx,
    );
    return stored.rows.length === 0 ? { recorded: false, needsTestSet: true } : { recorded: false };
  }
  const last = await sql<{
    max: number | null;
  }>`select max(version) as max from drive_config_version where drive_code = ${driveCode}`.execute(
    trx,
  );
  const expected = (last.rows[0]?.max ?? 0) + 1;
  if (version !== expected) {
    return { expected };
  }
  await sql`insert into drive_config_version (drive_code, version, content_hash, content, rules_version)
    values (${driveCode}, ${version}, ${contentHash}, ${record.content}, ${record.rulesVersion})`.execute(
    trx,
  );
  await insertTestSet(trx, record);
  return { recorded: true };
}

/** The test candidate file of a version: 1 insert, in the transaction of the caller. */
async function insertTestSet(trx: Transaction<CentralTables>, record: Version): Promise<void> {
  await sql`insert into drive_config_test_set (drive_code, version, candidates, open_points)
    values (${record.driveCode}, ${record.version}, ${record.candidates}, ${record.openPoints})`.execute(
    trx,
  );
}

type InsertResult = Awaited<ReturnType<typeof insertVersion>>;

/** Ends the transaction of withAudit without an audit_event row when nothing is inserted. */
class NotInserted extends Error {
  constructor(readonly result: InsertResult) {
    super('not inserted');
  }
}

/** The values of the audit rows of a record, and the 2 points where the recorder is different. */
export interface RecordVersionOptions {
  actor: string;
  reason: string;
  /** The ID of the record request (the recorder only); it goes into the audit context. */
  requestId?: string;
  /**
   * An equal version with no test set: `true` writes the set of an earlier release, `false` gives
   * `version_conflict`.
   */
  backfill: boolean;
  /** Runs first in the transaction of the insert; an error of it ends the transaction. */
  before?: (trx: Transaction<CentralTables>) => Promise<void>;
}

/** The request ID of the audit context; no key when there is no request. */
function requestOf(options: RecordVersionOptions): { requestId?: string } {
  return options.requestId === undefined ? {} : { requestId: options.requestId };
}

/** Step 6 through withAudit: the audit_event row only for a new version row. */
export async function recordVersion(
  db: Kysely<CentralTables>,
  record: Version,
  options: RecordVersionOptions,
): Promise<InsertResult> {
  const { driveCode, version, contentHash } = record;
  try {
    return await withAudit(
      db,
      {
        actorId: options.actor,
        actorRole: 'system',
        action: 'drive_config.recorded',
        objectType: 'drive_config',
        objectId: `${driveCode}/${String(version)}`,
        newValue: { driveCode, version, contentHash },
        reason: options.reason,
        ip: null,
        ...requestOf(options),
      },
      async (trx) => {
        await options.before?.(trx);
        const result = await insertVersion(trx, record);
        if (!('recorded' in result) || !result.recorded) {
          throw new NotInserted(result);
        }
        return result;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (error instanceof NotInserted) {
      if ('needsTestSet' in error.result) {
        if (!options.backfill) {
          return { code: 'version_conflict' };
        }
        await backfillTestSet(db, record, options);
        return { recorded: false };
      }
      return error.result;
    }
    throw error;
  }
}

/**
 * The version row exists but its test set does not (a version of an earlier release): the insert
 * of the set with its own audit_event row. The record lock of the caller prevents a second insert.
 */
async function backfillTestSet(
  db: Kysely<CentralTables>,
  record: Version,
  options: RecordVersionOptions,
): Promise<void> {
  const { driveCode, version, contentHash } = record;
  await withAudit(
    db,
    {
      actorId: options.actor,
      actorRole: 'system',
      action: 'drive_config.test_set_recorded',
      objectType: 'drive_config',
      objectId: `${driveCode}/${String(version)}`,
      newValue: { driveCode, version, contentHash },
      reason: options.reason,
      ip: null,
      ...requestOf(options),
    },
    (trx) => insertTestSet(trx, record),
    { isolationLevel: 'read committed' },
  );
}
