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
// - A table with no linked row gets an anchor with seq null and hash null.
// - A drive that does not answer gets 'unavailable' entries and 1 error line, and has no anchor.
//   Any other error of a table of a drive gives that table a 'failed' entry and 1 error line
//   (audit_table_failed), and has no anchor. An error of the central database fails the run.
// - The key is different for each run (decision D2), and the job does not read the store before
//   the put: a retry and 2 workers put 2 objects at 2 keys. No key gets a second version.
// - The job writes no database row (decision D3): no withAudit and no advisory lock.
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
import { openAuditDatabases, type AuditDatabaseRef, type AuditDatabases } from '../databases.js';
import type { AuditTable } from '../hash.js';
import { storage, type AuditStore } from '../store.js';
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

export type AuditAnchorDeps = AuditJobDeps & { store: AuditStore; retentionDays: number };

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];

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

// An entry of a table: with its anchor when the table was read.
interface Read {
  entry: AuditAnchorEntry;
  anchor?: AuditAnchor;
}

function noAnchor(database: string, table: AuditTable, status: AuditAnchorEntry['status']): Read {
  return { entry: { database, table, status, seq: null } };
}

// Both tables of 1 ready database. An error of prb_central makes the run fail. For a drive: after
// an error of unavailability, each later table of the drive is 'unavailable' too (1 error line
// for the drive); each other error gives the table a 'failed' entry and 1 error line.
async function readDatabase(
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  logger: AuditLogger,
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
      const { seq, hash } = await lastLinked(db, table);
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
        reads.push(noAnchor(database, table, 'failed'));
      }
    }
  }
  return reads;
}

async function readAll(databases: AuditDatabases, logger: AuditLogger): Promise<Read[]> {
  const reads: Read[] = [];
  for (const ref of await databases.list()) {
    if (ref.state !== 'ready') {
      reads.push(...TABLES.map((table) => noAnchor(ref.database, table, 'skipped')));
      continue;
    }
    reads.push(...(await readDatabase(databases, ref, logger)));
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

// Each pool of the run is closed, also on an error. An error of the close does not hide the error
// of the run, and after the reads it does not stop the put.
export async function runAuditAnchor(
  deps: AuditAnchorDeps,
): Promise<{ entries: AuditAnchorEntry[] }> {
  const now = deps.now?.() ?? new Date();
  await checkStore(deps.store, deps.logger);
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let reads: Read[];
  try {
    reads = await readAll(databases, deps.logger);
  } catch (error) {
    await databases.close().catch(() => undefined);
    throw error;
  }
  try {
    await databases.close();
  } catch (error) {
    deps.logger.error({ event: 'audit_close_failed', ...errorFields(error) }, 'audit close failed');
  }
  const anchors = reads.flatMap((read) => (read.anchor === undefined ? [] : [read.anchor]));
  await putAnchors(deps.store, now, anchors, deps.retentionDays);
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
