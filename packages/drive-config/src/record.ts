// `drive-config record`: the drive creation and the record of 1 configuration version in the
// central database, with its audit rows (design §8.3, §8.4 points 4 and 5, §14). The test
// candidates must pass before any connection. Each query is a `sql` template with parameters;
// the drive code goes into a database name only through createDriveDatabase of @prb/db.
import { isUnavailable, openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import {
  DbPlatformError,
  DriveExistsError,
  DriveUnavailableError,
  MigrationError,
  createDriveDatabase,
} from '@prb/db';
import { loadDriveConfig, loadDriveConfigText, runDrive } from '@prb/drives';
import { listAreaMasters } from '@prb/profile';
import type { RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import { sql } from 'kysely';
import type { Kysely, Transaction } from 'kysely';
import type { DriveFileSet } from './files.js';
import type { CentralTables, DriveState } from './tables.js';

export interface RecordOptions {
  /** From readDriveFiles. */
  files: DriveFileSet;
  actor: string;
  reason: string;
  /** MIGRATION_DATABASE_URL */
  url: string;
}

export type RecordErrorCode =
  | 'invalid_config'
  | 'test_candidates_missing'
  | 'test_candidates_failed'
  | 'not_migration_login'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'drive_exists'
  | 'drive_creation_failed'
  | 'version_conflict'
  | 'version_gap'
  | 'database_unavailable'
  | 'busy'
  | 'record_failed';

export type RecordResult =
  | { ok: true; driveCode: string; version: number; created: boolean; recorded: boolean }
  | {
      ok: false;
      code: RecordErrorCode;
      driveCode: string | null;
      version: number | null;
      /** The drive database was made before the error. */
      created: boolean;
      /** invalid_config */
      errors?: RuleError[];
      /** test_candidates_failed */
      report?: RunnerReport;
      /** version_gap */
      expected?: number;
      /**
       * A SQLSTATE (record_failed), a connection code of the fixed list (database_unavailable),
       * or the message of @prb/db (drive_exists, drive_creation_failed).
       */
      detail?: string;
    };

type Failure = Extract<RecordResult, { ok: false }>;

/**
 * The first key of the advisory lock of `record`; the second is hashtext(<driveCode>). The keys
 * in use: 7262 migrations (@prb/db), 7263 audit, 7264 drive statistics (@prb/summary), 7265 record.
 */
const LOCK_KEY = 7265;

/** The SQLSTATEs of a refused login (the password, the login, the right to connect). */
const LOGIN_REFUSED = new Set(['28P01', '28000', '42501']);

/** The connection codes that the output may show. */
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
]);

/**
 * The decoder of the candidate file and of the open point list. runDrive refuses a file that is not
 * UTF-8 before this decoder runs; a fatal decoder makes sure that a file is never stored with a
 * replacement character in place of a bad byte.
 */
const decoder = new TextDecoder('utf-8', { fatal: true });

const SQL_STATE = /^[0-9A-Z]{5}$/;

/** The step of the run: it selects the meaning of an error. */
type Stage = 'login' | 'drive' | 'record';

interface Progress {
  stage: Stage;
  created: boolean;
}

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

function codeOf(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? typeof error.code === 'string'
      ? error.code
      : undefined
    : undefined;
}

/** The result of an error of the database or of createDriveDatabase; rethrows an unknown error. */
function failureOf(error: unknown, progress: Progress): Pick<Failure, 'code' | 'detail'> {
  if (error instanceof DbPlatformError) {
    if (error instanceof DriveExistsError) {
      return { code: 'drive_exists', detail: error.message };
    }
    if (error instanceof DriveUnavailableError) {
      return { code: 'database_unavailable' };
    }
    if (error instanceof MigrationError && error.code === 'not_migration_login') {
      return { code: 'not_migration_login' };
    }
    if (error instanceof MigrationError && error.code === 'lock_timeout') {
      return { code: 'busy' };
    }
    return { code: 'drive_creation_failed', detail: error.message };
  }
  const code = codeOf(error);
  if (progress.stage === 'login' && code !== undefined && LOGIN_REFUSED.has(code)) {
    return { code: 'not_migration_login' };
  }
  if (isUnavailable(error)) {
    return code !== undefined && CONNECTION_CODES.has(code)
      ? { code: 'database_unavailable', detail: code }
      : { code: 'database_unavailable' };
  }
  if (code === '55P03') {
    return { code: 'busy' };
  }
  if (progress.stage === 'record' && code !== undefined && SQL_STATE.test(code)) {
    return { code: 'record_failed', detail: code };
  }
  throw error;
}

async function driveState(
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
async function insertVersion(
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

/** Step 6 through withAudit: the audit_event row only for a new version row. */
async function recordVersion(
  db: Kysely<CentralTables>,
  record: Version,
  options: Omit<RecordOptions, 'files'>,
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
      },
      async (trx) => {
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
  options: Omit<RecordOptions, 'files'>,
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
    },
    (trx) => insertTestSet(trx, record),
    { isolationLevel: 'read committed' },
  );
}

/** Steps 3 to 6 on 1 pinned connection. */
async function recordOn(
  db: Kysely<CentralTables>,
  record: Version,
  options: Omit<RecordOptions, 'files'>,
  progress: Progress,
): Promise<RecordResult> {
  const { driveCode, version } = record;
  const refuse = (code: RecordErrorCode, more: Partial<Failure> = {}): Failure => ({
    ok: false,
    code,
    driveCode,
    version,
    created: progress.created,
    ...more,
  });

  // Step 3: only a member of prb_owner (the migration login) records a version.
  const login = await sql<{
    ok: boolean;
  }>`select pg_has_role(session_user, 'prb_owner', 'MEMBER') as ok`.execute(db);
  if (login.rows[0]?.ok !== true) {
    return refuse('not_migration_login');
  }

  // Step 3b (R1-87 P3): each code of rules.profileAreas is a row of the master tables. Before the
  // lock and the drive database, so a refused file makes no database and no row.
  const masters = await listAreaMasters(db as unknown as Kysely<unknown>);
  const checked = loadDriveConfigText(record.content, {
    layoutCheck: true,
    areaCodes: {
      districts: new Set(masters.districts.map((row) => row.code)),
      subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
    },
  });
  if (!checked.ok) {
    return refuse('invalid_config', { errors: checked.errors });
  }

  // Step 4: the lock serialises all record runs of 1 drive. It ends at the latest with the
  // connection.
  progress.stage = 'drive';
  await sql`select set_config('lock_timeout', '120s', false)`.execute(db);
  await sql`select pg_advisory_lock(${sql.lit(LOCK_KEY)}, hashtext(${driveCode}))`.execute(db);
  try {
    // Step 5: the drive database.
    const state = await driveState(db, driveCode);
    if (state === 'creating') {
      return refuse('drive_not_ready');
    }
    if (state === undefined || state === 'failed') {
      // A new drive starts with version 1; a failed drive is made again (the R1-02 retry).
      if (version !== 1) {
        return refuse(state === undefined ? 'drive_not_found' : 'drive_not_ready');
      }
      await createDriveDatabase({ code: driveCode }, { url: options.url });
      progress.created = true;
    }

    // Step 6.
    progress.stage = 'record';
    const result = await recordVersion(db, record, options);
    if ('recorded' in result) {
      return { ok: true, driveCode, version, created: progress.created, recorded: result.recorded };
    }
    return 'expected' in result
      ? refuse('version_gap', { expected: result.expected })
      : refuse(result.code);
  } finally {
    await sql`select pg_advisory_unlock(${sql.lit(LOCK_KEY)}, hashtext(${driveCode}))`
      .execute(db)
      .catch(() => undefined);
  }
}

/** A configuration that passed steps 1 and 2: the values of its version record. */
export type PreparedRecord = { ok: true; record: Version } | Failure;

/**
 * Steps 1 and 2 of "record steps" of the plan: the loader and the test candidates, before any
 * setting or connection.
 */
export function prepareRecord(files: DriveFileSet): PreparedRecord {
  const loaded = loadDriveConfig(files.config, files.configPath, { layoutCheck: true });
  if (!loaded.ok) {
    return {
      ok: false,
      code: 'invalid_config',
      driveCode: null,
      version: null,
      created: false,
      errors: loaded.errors,
    };
  }
  const { driveCode, version } = loaded.facts;
  const head = { ok: false as const, driveCode, version, created: false };
  if (files.candidates === null) {
    return { ...head, code: 'test_candidates_missing' };
  }
  const report = runDrive({ ...files, candidates: files.candidates });
  if (report.status !== 'passed') {
    return { ...head, code: 'test_candidates_failed', report };
  }
  return {
    ok: true,
    record: {
      driveCode,
      version,
      contentHash: loaded.contentHash,
      content: loaded.canonicalText,
      rulesVersion: loaded.rules.version,
      candidates: decoder.decode(files.candidates),
      openPoints: files.openPoints === null ? null : decoder.decode(files.openPoints),
    },
  };
}

/**
 * Steps 3 to 6 of "record steps" of the plan for a prepared record. The drive database is made for
 * version 1 of a new drive. A refused request writes no row. Throws only an unexpected error.
 */
export async function recordPrepared(
  record: Version,
  options: Omit<RecordOptions, 'files'>,
): Promise<RecordResult> {
  const { driveCode, version } = record;
  const progress: Progress = { stage: 'login', created: false };
  const db = openDatabase<CentralTables>(parseConnectionUrl(options.url), 1);
  try {
    return await db.connection().execute((pinned) => recordOn(pinned, record, options, progress));
  } catch (error) {
    return {
      ok: false,
      driveCode,
      version,
      created: progress.created,
      ...failureOf(error, progress),
    };
  } finally {
    await db.destroy();
  }
}

/**
 * Records 1 configuration version (the steps of "record steps" of the plan). The drive database is
 * made for version 1 of a new drive. A refused request writes no row. Throws only an unexpected
 * error.
 */
export async function recordDriveConfig(options: RecordOptions): Promise<RecordResult> {
  const prepared = prepareRecord(options.files);
  return prepared.ok ? recordPrepared(prepared.record, options) : prepared;
}
