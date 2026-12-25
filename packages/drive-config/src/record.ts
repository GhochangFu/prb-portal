// `drive-config record`: the drive creation and the record of 1 configuration version in the
// central database, with its audit rows (design §8.3, §8.4 points 4 and 5, §14). The test
// candidates must pass before any connection. Each query is a `sql` template with parameters;
// the drive code goes into a database name only through createDriveDatabase of @prb/db.
import { isUnavailable, openDatabase, parseConnectionUrl } from '@prb/audit';
import {
  DbPlatformError,
  DriveExistsError,
  DriveUnavailableError,
  MigrationError,
  createDriveDatabase,
} from '@prb/db';
import { loadDriveConfigText } from '@prb/drives';
import { listAreaMasters } from '@prb/profile';
import type { RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { DriveFileSet } from './files.js';
import { prepareRecord } from './prepare-record.js';
import { LOCK_KEY, driveState, recordVersion } from './record-version.js';
import type { Version } from './record-version.js';
import type { CentralTables } from './tables.js';

export { prepareRecord } from './prepare-record.js';
export type { PreparedRecord } from './prepare-record.js';
export type { Version } from './record-version.js';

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

const SQL_STATE = /^[0-9A-Z]{5}$/;

/** The step of the run: it selects the meaning of an error. */
type Stage = 'login' | 'drive' | 'record';

interface Progress {
  stage: Stage;
  created: boolean;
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
    const result = await recordVersion(db, record, {
      actor: options.actor,
      reason: options.reason,
      backfill: true,
    });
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
