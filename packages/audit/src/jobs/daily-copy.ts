// The daily copy job (design 14.4, owner answer Q5): each closed IST day of each audit table of
// prb_central and of each ready drive is copied to a write-once store. The copy of a day is a data
// object (1 auditLine and \n for each linked row of the day, in seq order) and a manifest, both
// with Object Lock, then 1 audit_copy row. The day of a row is the IST day of its linked_at. Each
// table is copied in 1 withAudit transaction in read committed, after its advisory lock: 2 runs at
// the same time make 1 copy. A run that fails in the middle rolls back its audit_copy rows; the
// next run finds the objects it put and checks that their bytes are equal.
//
// Before the copy of a table, its state is checked (finding C1): the highest audit_copy day must
// not be after the last closed day. The manifest in the store (its oldest version) of the row of
// that day, and of the row with the highest last_seq (the resume point), must have the last_seq
// and the sha256 of its audit_copy row. prb_app can insert into audit_copy, so a forged row must
// not stop the copy without a sign. A linked_at that a Date cannot hold is an error too: it would
// end the rows of a day.
//
// A drive that is not ready is skipped. A table of a drive that does not answer gets an
// 'unavailable' entry, and the drive gets 1 error line; the run goes on. Each other error of a
// table of a drive, and each AuditJobError of a table (also of prb_central), gives the table a
// 'failed' entry and 1 error line (audit_table_failed), and the run goes on (finding I1); at its
// end, after the info line, the run throws AuditJobError('tables_failed'), so BullMQ tries again
// (the copy is idempotent). Any other error of the central database and any storage error make
// the run fail at once. A log line holds no URL, no key and no value of a row.
import { createHash } from 'node:crypto';
import { sql, type Kysely, type Transaction } from 'kysely';
import { canonicalJson, JsonNumber, parseLossless, type JsonValue } from '../canonical-json.js';
import { isUnavailable } from '../connection.js';
import { openAuditDatabases, type AuditDatabaseRef, type AuditDatabases } from '../databases.js';
import { addDays, endOfIstDay, istDay, objectKeys, retainUntil } from '../days.js';
import { AuditJobError } from '../errors.js';
import { auditLine, parseAuditLine, type AuditTable } from '../hash.js';
import { readLinkedRows, type LinkedRow } from '../rows.js';
import { isStorageError, storage, type AuditStore } from '../store.js';
import { withAudit } from '../with-audit.js';
import { logTableFailed } from './failures.js';
import type { AuditJobDeps, AuditLogger } from './link.js';

export interface AuditCopyEntry {
  database: string;
  table: AuditTable;
  day?: string; // 'YYYY-MM-DD'
  status: 'copied' | 'already_copied' | 'skipped' | 'unavailable' | 'failed';
}

export type AuditDailyCopyDeps = AuditJobDeps & { store: AuditStore; retentionDays: number };

const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const PAGE = 1000;

const COPY_CONTEXT = {
  actorId: 'audit-daily-copy',
  actorRole: 'system',
  action: 'audit.copy',
  ip: null,
} as const;

// One fixed statement for each table.
async function lockTable(trx: Transaction<unknown>, table: AuditTable): Promise<void> {
  if (table === 'audit_event') {
    await sql`select pg_catalog.pg_advisory_xact_lock(7263, 11)`.execute(trx);
  } else {
    await sql`select pg_catalog.pg_advisory_xact_lock(7263, 12)`.execute(trx);
  }
}

// One audit_copy row: its day, last_seq and object_sha256.
interface CopyRow {
  day: string;
  lastSeq: string | null;
  sha256: string;
}

// The audit_copy row of the table with the highest day, and the row with the highest last_seq
// (the resume point of the copy; none when no row has a last_seq).
interface CopyState {
  latest: CopyRow;
  resume: CopyRow | undefined;
}

// The state of the copies of the table, or undefined when the table has no copy. (table_name,
// day) is the primary key of audit_copy: a day names one row.
async function copied(
  trx: Transaction<unknown>,
  table: AuditTable,
): Promise<CopyState | undefined> {
  const result = await sql<{
    day: string;
    day_last_seq: string | null;
    day_sha256: string;
    seq_day: string | null;
    last_seq: string | null;
    seq_sha256: string | null;
  }>`select pg_catalog.to_char(c.day, 'YYYY-MM-DD') as day, c.last_seq::text as day_last_seq,
      c.object_sha256 as day_sha256, r.day as seq_day, r.last_seq, r.object_sha256 as seq_sha256
    from public.audit_copy c
    left join lateral (select pg_catalog.to_char(m.day, 'YYYY-MM-DD') as day,
        m.last_seq::text as last_seq, m.object_sha256
      from public.audit_copy m where m.table_name = ${table} and m.last_seq is not null
      order by m.last_seq desc, m.day desc limit 1) r on true
    where c.table_name = ${table}
    order by c.day desc limit 1`.execute(trx);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  const resume =
    row.seq_day === null || row.seq_sha256 === null
      ? undefined
      : { day: row.seq_day, lastSeq: row.last_seq, sha256: row.seq_sha256 };
  return {
    latest: { day: row.day, lastSeq: row.day_last_seq, sha256: row.day_sha256 },
    resume,
  };
}

// True when the manifest has the lastSeq and the sha256 of the audit_copy row of its day.
function manifestMatches(bytes: Uint8Array, row: CopyRow): boolean {
  let fields: JsonValue;
  try {
    fields = parseLossless(Buffer.from(bytes).toString('utf8'));
  } catch {
    return false;
  }
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return false;
  if (fields instanceof JsonNumber) return false;
  const { lastSeq, sha256 } = fields;
  const seq = lastSeq instanceof JsonNumber ? lastSeq.source : lastSeq;
  return seq === row.lastSeq && sha256 === row.sha256;
}

// The manifest of the row is read in its oldest version, at the key of its day (never at the
// object_key of the row).
async function checkManifest(copy: TableCopy, row: CopyRow): Promise<void> {
  const keys = objectKeys(copy.database, copy.table, row.day);
  const manifest = await storage(() => copy.store.getOldest(keys.manifest));
  if (manifest === undefined || !manifestMatches(manifest, row)) {
    throw new AuditJobError('copy_manifest_mismatch');
  }
}

// The checks of finding C1 (c) and of residual repair R1 before the copy of a table: the row of
// the highest day, then the row of the resume point when it is another row.
async function checkCopyState(copy: TableCopy, state: CopyState): Promise<void> {
  if (state.latest.day > copy.last) throw new AuditJobError('copy_day_after_last');
  await checkManifest(copy, state.latest);
  if (state.resume !== undefined && state.resume.day !== state.latest.day) {
    await checkManifest(copy, state.resume);
  }
}

interface ParsedRow {
  seq: string;
  line: string; // the auditLine
  hash: string | null;
  linkedAt: number; // ms
}

// A linked_at that a Date cannot hold (NaN: infinity, a year after 9999) is an error: the row
// would end the rows of each day, and the copy would write days with 0 rows.
function parseRow(row: LinkedRow, table: AuditTable): ParsedRow {
  const value = parseAuditLine(row.line);
  const linkedAt = typeof value.linked_at === 'string' ? Date.parse(value.linked_at) : Number.NaN;
  if (Number.isNaN(linkedAt)) throw new AuditJobError('linked_at_invalid');
  return {
    seq: row.seq,
    line: auditLine(value, table),
    hash: typeof value.hash === 'string' ? value.hash : null,
    linkedAt,
  };
}

// The linked rows of the table after a seq, in seq order, read in pages of PAGE rows.
function rowReader(trx: Transaction<unknown>, table: AuditTable, afterSeq: bigint | null) {
  let page: ParsedRow[] = [];
  let index = 0;
  let after = afterSeq;
  let done = false;
  return {
    async peek(): Promise<ParsedRow | undefined> {
      if (index >= page.length && !done) {
        const rows = await readLinkedRows(trx, table, after, PAGE);
        page = rows.map((row) => parseRow(row, table));
        index = 0;
        done = rows.length < PAGE;
        const last = rows.at(-1);
        if (last !== undefined) after = BigInt(last.seq);
      }
      return page[index];
    },
    skip(): void {
      index += 1;
    },
  };
}

// Puts the object, or checks the bytes of the object that a run before put.
async function putOnce(store: AuditStore, key: string, body: Buffer, until: Date): Promise<void> {
  const existing = await storage(() => store.getOldest(key));
  if (existing === undefined) {
    await storage(() => store.put(key, body, until));
    return;
  }
  if (!body.equals(existing)) throw new AuditJobError('copy_object_differs');
}

interface TableCopy {
  database: string;
  table: AuditTable;
  last: string;
  store: AuditStore;
  retentionDays: number;
}

// The copies of the days of one table, in the transaction of the caller.
async function copyTable(trx: Transaction<unknown>, copy: TableCopy): Promise<AuditCopyEntry[]> {
  const { database, table, last } = copy;
  await lockTable(trx, table);
  // After the lock: in read committed, this read sees the copies of a run that held the lock.
  const state = await copied(trx, table);
  if (state !== undefined) await checkCopyState(copy, state);
  const lastSeq = state?.resume?.lastSeq ?? null;
  const reader = rowReader(trx, table, lastSeq === null ? null : BigInt(lastSeq));
  const entries: AuditCopyEntry[] = [];
  let from: string;
  if (state !== undefined) {
    // The last copied day gives already_copied.
    entries.push({ database, table, day: state.latest.day, status: 'already_copied' });
    from = addDays(state.latest.day, 1);
  } else {
    const first = await reader.peek();
    const firstDay = first === undefined ? last : istDay(new Date(first.linkedAt));
    from = firstDay < last ? firstDay : last;
  }

  for (let day = from; day <= last; day = addDays(day, 1)) {
    // The rows of the day: in seq order, up to the first row linked after the end of the day.
    const end = endOfIstDay(day).getTime();
    const rows: ParsedRow[] = [];
    let row = await reader.peek();
    while (row !== undefined && row.linkedAt < end) {
      rows.push(row);
      reader.skip();
      row = await reader.peek();
    }
    const data = Buffer.from(rows.map((parsed) => `${parsed.line}\n`).join(''), 'utf8');
    const sha256 = createHash('sha256').update(data).digest('hex');
    const firstRow = rows[0];
    const lastRow = rows.at(-1);
    const manifest = Buffer.from(
      canonicalJson({
        firstSeq: firstRow === undefined ? null : new JsonNumber(firstRow.seq),
        lastSeq: lastRow === undefined ? null : new JsonNumber(lastRow.seq),
        rowCount: rows.length,
        lastHash: lastRow?.hash ?? null,
        sha256,
      }),
      'utf8',
    );
    const keys = objectKeys(database, table, day);
    const until = retainUntil(day, copy.retentionDays);
    await putOnce(copy.store, keys.data, data, until);
    await putOnce(copy.store, keys.manifest, manifest, until);
    await sql`insert into public.audit_copy (table_name, day, first_seq, last_seq, row_count,
        last_hash, object_key, object_sha256)
      values (${table}, ${day}::date, ${firstRow?.seq ?? null}::bigint,
        ${lastRow?.seq ?? null}::bigint, ${rows.length}, ${lastRow?.hash ?? null}, ${keys.data},
        ${sha256})`.execute(trx);
    entries.push({ database, table, day, status: 'copied' });
  }
  return entries;
}

// Both tables of one database, each in its own transaction. A table of a drive that does not
// answer gets an 'unavailable' entry; the drive gets at most 1 error line.
async function copyDatabase(
  databases: AuditDatabases,
  ref: AuditDatabaseRef,
  deps: AuditDailyCopyDeps,
  last: string,
): Promise<AuditCopyEntry[]> {
  const db: Kysely<unknown> = ref.driveCode === null ? databases.central : databases.open(ref);
  const entries: AuditCopyEntry[] = [];
  let logged = false;
  for (const table of TABLES) {
    try {
      const copy: TableCopy = {
        database: ref.database,
        table,
        last,
        store: deps.store,
        retentionDays: deps.retentionDays,
      };
      entries.push(
        ...(await withAudit(db, COPY_CONTEXT, (trx) => copyTable(trx, copy), {
          isolationLevel: 'read committed',
        })),
      );
    } catch (error) {
      // A storage error can have a network code: it is not a drive that does not answer.
      if (isStorageError(error)) throw error;
      if (ref.driveCode === null && !(error instanceof AuditJobError)) throw error;
      if (ref.driveCode !== null && isUnavailable(error)) {
        if (!logged) {
          deps.logger.error(
            { event: 'audit_database_unavailable', database: ref.database, drive: ref.driveCode },
            'audit database unavailable',
          );
          logged = true;
        }
        entries.push({ database: ref.database, table, status: 'unavailable' });
      } else {
        logTableFailed(deps.logger, ref.database, table, error);
        entries.push({ database: ref.database, table, status: 'failed' });
      }
    }
  }
  return entries;
}

async function copyAll(
  databases: AuditDatabases,
  deps: AuditDailyCopyDeps,
  last: string,
): Promise<AuditCopyEntry[]> {
  const entries: AuditCopyEntry[] = [];
  for (const ref of await databases.list()) {
    if (ref.state !== 'ready') {
      entries.push(
        ...TABLES.map((table) => ({ database: ref.database, table, status: 'skipped' as const })),
      );
      continue;
    }
    entries.push(...(await copyDatabase(databases, ref, deps, last)));
  }
  return entries;
}

// The store is checked first: a bucket without Object Lock (or a store that does not answer) gives
// 1 error line and the run fails before any copy.
async function checkStore(store: AuditStore, logger: AuditLogger): Promise<void> {
  try {
    await store.assertWriteOnce();
  } catch (error) {
    logger.error(
      {
        event: 'audit_store_check_failed',
        reason: error instanceof AuditJobError ? error.code : 'store_error',
      },
      'audit store check failed',
    );
    throw error;
  }
}

// Each pool of the run is closed, also on an error. An error of the close does not hide the error
// of the run.
export async function runAuditDailyCopy(
  deps: AuditDailyCopyDeps,
): Promise<{ entries: AuditCopyEntry[] }> {
  const now = deps.now?.() ?? new Date();
  await checkStore(deps.store, deps.logger);
  // The last closed day: the IST day before today.
  const last = addDays(istDay(now), -1);
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let entries: AuditCopyEntry[];
  try {
    entries = await copyAll(databases, deps, last);
  } catch (error) {
    await databases.close().catch(() => undefined);
    throw error;
  }
  await databases.close();
  const count = (status: AuditCopyEntry['status']): number =>
    entries.filter((entry) => entry.status === status).length;
  deps.logger.info(
    {
      event: 'audit_daily_copy_run',
      copied: count('copied'),
      alreadyCopied: count('already_copied'),
      skipped: count('skipped'),
      unavailable: count('unavailable'),
      failed: count('failed'),
    },
    'audit daily copy run',
  );
  if (count('failed') > 0) throw new AuditJobError('tables_failed');
  return { entries };
}
