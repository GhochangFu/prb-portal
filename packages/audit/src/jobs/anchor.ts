// The hourly anchor job (design 14.4, R1-41). Each run reads the last linked seq and its hash of
// both audit tables of prb_central and of each ready drive, and puts 1 object with these anchors
// in the write-once store (decision D1 of the item plan). The chain check compares each chain
// with all anchors: a superuser who changes rows and calculates the chain again gets a mismatch.
//
// The rules:
// - The store is checked first (Object Lock): a bucket that is not write-once fails the run
//   before a database is opened.
// - The list of the databases is read 1 time, at the start of the run. A drive that is not ready
//   is skipped: no session is opened to it.
// - The last linked row of a table is read with 1 fixed statement for each table (no dynamic
//   SQL). The statement reads seq and hash of 1 row in 1 snapshot, uses the index of seq, and
//   takes no lock that an insert or the link job waits for. The job does not compute a hash.
// - When the first read of a table finds no linked row, the job reads again in 1 short
//   read-committed transaction: it sets lock_timeout (a parameter, default 10 minutes), takes the
//   advisory lock of the link of that table ((7263, 1) audit_event, (7263, 2) audit_change: the
//   lock of audit_link, 1 fixed statement for each table), and reads the last linked row. The lock
//   waits until a link that runs commits, so the second read sees its rows (a point anchor): a
//   link sets linked_at after it takes the lock, and the first link of a table can run longer
//   than 5 minutes. When the second read finds no linked row, the table gets an anchor with seq
//   null and hash null (an empty anchor). That empty anchor is honest: each later link takes the
//   lock after this moment, so its linked_at is after anchoredAt (taken before the reads). The
//   lock ends with that transaction. A table with a linked row takes no lock.
// - A lock wait longer than the lock timeout (55P03) gives the table a 'failed' entry and 1 error
//   line (audit_table_failed), and no anchor; also for a table of prb_central (owner answer F1).
//   The lock timeout (emptyReadLockTimeoutMs) is an integer from 1 to 600000 ms; another value
//   fails the run before the store check (anchor_lock_timeout_invalid).
// - A drive that does not answer gets 'unavailable' entries and 1 error line, and has no anchor.
//   Any other error of a table of a drive gives that table a 'failed' entry and 1 error line
//   (audit_table_failed), and has no anchor. Each other error of the central database fails the
//   run.
// - The key is different for each run (decision D2), and the job does not read the store before
//   the put: a retry and 2 workers put 2 objects at 2 keys. No key gets a second version.
// - R1-43 (decision D10): after the put and the run rows, a run at or after 01:00 IST puts the
//   daily summary of the day before (jobs/anchor-day.ts) when that day has anchor objects and no
//   summary. It lists 2 prefixes of that day (the summaries, then the anchors) and reads the
//   anchor objects of that day. 2 workers can put 2 summaries with the same points. An error of
//   this step gives 1 error line (audit_anchor_day_failed, name and code only) and the run
//   returns.
// - R1-65 (owner answer Q3 of 2026-12-14; it replaces decision D3 of R1-41): the job records each
//   run in audit_anchor_run of prb_central (jobs/anchor-run.ts), 1 row for each database and table,
//   in 1 withAudit transaction after the put. A failed run is recorded too: the store check or the
//   central read fails -> 1 row run_failed; the put fails -> each table that was read gets not_put.
//   Then the first error is thrown as before. An error of the record is logged
//   (audit_anchor_run_record_failed) and never hides the first error; after a good put the run
//   still returns. The job takes an advisory lock only for the second read of a table with no
//   linked row (above).
// - An error of the close after the reads is logged (audit_close_failed, name and code only) and the
//   put goes on.
// - A run returns after the put, also with a failed table (owner answer F1): the info line names
//   each failed table (failedTables, database/table), and the next hourly run reads it again. The
//   run throws only when no object was written: the store check, the central database or the put.
// A log line holds no URL, no key, no hash and no value of a row.
import { randomBytes } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { anchorBytes, anchorKey, anchorRetainUntil, type AuditAnchor } from '../anchors.js';
import { isUnavailable } from '../connection.js';
import { AuditJobError } from '../errors.js';
import { openAuditDatabases, type AuditDatabaseRef, type AuditDatabases } from '../databases.js';
import type { AuditTable } from '../hash.js';
import { storage, type AuditStore } from '../store.js';
import {
  recordAnchorRun,
  runFailedRow,
  type AnchorRunErrorCode,
  type AnchorRunRow,
} from './anchor-run.js';
import { writeDaySummary } from './anchor-day.js';
import { errorFields, logTableFailed } from './failures.js';
import type { AuditJobDeps, AuditLogger } from './link.js';
import { checkStore } from './store-check.js';

export const AUDIT_ANCHOR_JOB = 'audit-anchor';
export const AUDIT_ANCHOR_QUEUE = 'audit-anchor';

export interface AuditAnchorEntry {
  database: string;
  table: AuditTable;
  status: 'anchored' | 'skipped' | 'unavailable' | 'failed';
  seq: number | null; // the anchored seq; null: no linked row, or no anchor
}

export type AuditAnchorDeps = AuditJobDeps & {
  store: AuditStore;
  retentionDays: number;
  // The longest wait for the link lock of a table with no linked row, in ms: an integer from 1 to
  // MAX_LOCK_TIMEOUT_MS. Default MAX_LOCK_TIMEOUT_MS (10 minutes).
  emptyReadLockTimeoutMs?: number;
};

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const MAX_LOCK_TIMEOUT_MS = 600_000;
// SQLSTATE lock_not_available: the lock_timeout ended the wait.
const LOCK_NOT_AVAILABLE = '55P03';

interface LastLinked {
  seq: string;
  hash: string;
}

// The seq and the hash of the last linked row of the table. One fixed statement for each table.
async function lastLinked(
  db: Kysely<unknown>,
  table: AuditTable,
): Promise<{ seq: bigint | null; hash: string | null }> {
  const found =
    table === 'audit_event'
      ? await sql<LastLinked>`select t.seq::text as seq, t.hash from public.audit_event t
          where t.seq is not null order by t.seq desc limit 1`.execute(db)
      : await sql<LastLinked>`select t.seq::text as seq, t.hash from public.audit_change t
          where t.seq is not null order by t.seq desc limit 1`.execute(db);
  const row = found.rows[0];
  return row === undefined ? { seq: null, hash: null } : { seq: BigInt(row.seq), hash: row.hash };
}

// The read of lastLinked after the link lock of the table, in 1 read-committed transaction (each
// statement sees the rows that a link committed before it). The lock timeout is a parameter of
// set_config, never SQL text. One fixed statement of the lock for each table.
async function lastLinkedAfterLink(
  db: Kysely<unknown>,
  table: AuditTable,
  lockTimeoutMs: number,
): Promise<{ seq: bigint | null; hash: string | null }> {
  return db
    .transaction()
    .setIsolationLevel('read committed')
    .execute(async (trx) => {
      await sql`select pg_catalog.set_config('lock_timeout', ${String(lockTimeoutMs)}, true)`.execute(
        trx,
      );
      if (table === 'audit_event') {
        await sql`select pg_catalog.pg_advisory_xact_lock(7263, 1)`.execute(trx);
      } else {
        await sql`select pg_catalog.pg_advisory_xact_lock(7263, 2)`.execute(trx);
      }
      return lastLinked(trx, table);
    });
}

function isLockTimeout(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === LOCK_NOT_AVAILABLE
  );
}

// An entry of a table: with its anchor when the table was read, and the code of a failed table.
interface Read {
  entry: AuditAnchorEntry;
  anchor?: AuditAnchor;
  errorCode?: 'lock_timeout' | 'table_failed';
}

function noAnchor(database: string, table: AuditTable, status: AuditAnchorEntry['status']): Read {
  return { entry: { database, table, status, seq: null } };
}

function failedRead(database: string, table: AuditTable, error: unknown): Read {
  return {
    ...noAnchor(database, table, 'failed'),
    errorCode: isLockTimeout(error) ? 'lock_timeout' : 'table_failed',
  };
}

// Both tables of 1 ready database. An error of prb_central makes the run fail, except a lock
// timeout of the second read of a table with no linked row (a 'failed' entry). For a drive: after
// an error of unavailability, each later table of the drive is 'unavailable' too (1 error line
// for the drive); each other error gives the table a 'failed' entry and 1 error line.
async function readDatabase(
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  logger: AuditLogger,
  lockTimeoutMs: number,
): Promise<Read[]> {
  const db = ref.driveCode === null ? databases.central : databases.open(ref);
  const { database } = ref;
  const reads: Read[] = [];
  let down = false;
  for (const table of TABLES) {
    if (down) {
      reads.push(noAnchor(database, table, 'unavailable'));
      continue;
    }
    try {
      let { seq, hash } = await lastLinked(db, table);
      if (seq === null) {
        try {
          ({ seq, hash } = await lastLinkedAfterLink(db, table, lockTimeoutMs));
        } catch (error) {
          if (!isLockTimeout(error)) throw error;
          logTableFailed(logger, database, table, error);
          reads.push(failedRead(database, table, error));
          continue;
        }
      }
      reads.push({
        entry: { database, table, status: 'anchored', seq: seq === null ? null : Number(seq) },
        anchor: { database, table, seq, hash },
      });
    } catch (error) {
      if (ref.driveCode === null) throw error;
      if (isUnavailable(error)) {
        logger.error(
          { event: 'audit_database_unavailable', database, drive: ref.driveCode },
          'audit database unavailable',
        );
        down = true;
        reads.push(noAnchor(database, table, 'unavailable'));
      } else {
        logTableFailed(logger, database, table, error);
        reads.push(failedRead(database, table, error));
      }
    }
  }
  return reads;
}

async function readAll(
  databases: AuditDatabases,
  logger: AuditLogger,
  lockTimeoutMs: number,
): Promise<Read[]> {
  const reads: Read[] = [];
  for (const ref of await databases.list()) {
    if (ref.state !== 'ready') {
      reads.push(...TABLES.map((table) => noAnchor(ref.database, table, 'skipped')));
      continue;
    }
    reads.push(...(await readDatabase(databases, ref, logger, lockTimeoutMs)));
  }
  return reads;
}

// Puts the anchor object of the run at a new key. The only code that writes the layout of the
// objects (with anchorKey and anchorBytes of anchors.ts).
async function putAnchors(
  store: AuditStore,
  now: Date,
  anchors: readonly AuditAnchor[],
  retentionDays: number,
): Promise<void> {
  const body = anchorBytes(now, anchors);
  const key = anchorKey(now, randomBytes(16).toString('hex'));
  await storage(() => store.put(key, body, anchorRetainUntil(now, retentionDays)));
}

// The run row of each read (R1-65). With a put error: each read with an anchor gets not_put
// with that code and no seq (no object holds it).
function runRowsOf(reads: readonly Read[], putError?: AnchorRunErrorCode): AnchorRunRow[] {
  return reads.map((read) => {
    const { database, table, status } = read.entry;
    if (read.anchor !== undefined && putError !== undefined) {
      return { database, table, status: 'not_put', lastSeq: null, errorCode: putError };
    }
    return {
      database,
      table,
      status,
      lastSeq: read.anchor?.seq ?? null,
      errorCode: read.errorCode ?? null,
    };
  });
}

// Each pool of the run is closed, also on an error. An error of the close does not hide the error
// of the run, and after the reads it does not stop the put.
export async function runAuditAnchor(
  deps: AuditAnchorDeps,
): Promise<{ entries: AuditAnchorEntry[] }> {
  const lockTimeoutMs = deps.emptyReadLockTimeoutMs ?? MAX_LOCK_TIMEOUT_MS;
  if (
    !Number.isInteger(lockTimeoutMs) ||
    lockTimeoutMs < 1 ||
    lockTimeoutMs > MAX_LOCK_TIMEOUT_MS
  ) {
    throw new AuditJobError('anchor_lock_timeout_invalid');
  }
  const now = deps.now?.() ?? new Date();
  const record = (rows: readonly AnchorRunRow[]): Promise<boolean> =>
    recordAnchorRun(deps.centralDatabaseUrl, deps.logger, now, rows);
  try {
    await checkStore(deps.store, deps.logger);
  } catch (error) {
    const code =
      error instanceof AuditJobError && error.code === 'bucket_not_write_once'
        ? 'bucket_not_write_once'
        : 'storage_error';
    await record([runFailedRow(code)]);
    throw error;
  }
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let reads: Read[];
  try {
    reads = await readAll(databases, deps.logger, lockTimeoutMs);
  } catch (error) {
    await databases.close().catch(() => undefined);
    await record([runFailedRow('central_failed')]);
    throw error;
  }
  try {
    await databases.close();
  } catch (error) {
    deps.logger.error({ event: 'audit_close_failed', ...errorFields(error) }, 'audit close failed');
  }
  const anchors = reads.flatMap((read) => (read.anchor === undefined ? [] : [read.anchor]));
  try {
    await putAnchors(deps.store, now, anchors, deps.retentionDays);
  } catch (error) {
    await record(
      runRowsOf(reads, error instanceof AuditJobError ? 'anchor_invalid' : 'storage_error'),
    );
    throw error;
  }
  await record(runRowsOf(reads));
  // R1-43: the summary of the day before. An error here does not fail the run: the anchor object
  // of the run is in the store.
  try {
    await writeDaySummary(deps.store, now, deps.retentionDays, deps.centralDatabaseUrl);
  } catch (error) {
    deps.logger.error(
      { event: 'audit_anchor_day_failed', ...errorFields(error) },
      'audit anchor day failed',
    );
  }
  const entries = reads.map((read) => read.entry);
  const count = (status: AuditAnchorEntry['status']): number =>
    entries.filter((entry) => entry.status === status).length;
  deps.logger.info(
    {
      event: 'audit_anchor_run',
      anchored: count('anchored'),
      skipped: count('skipped'),
      unavailable: count('unavailable'),
      failed: count('failed'),
      failedTables: entries
        .filter((entry) => entry.status === 'failed')
        .map((entry) => `${entry.database}/${entry.table}`),
    },
    'audit anchor run',
  );
  return { entries };
}
