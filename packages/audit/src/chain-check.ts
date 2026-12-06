// The check of the hash chain of one audit table (design 14.3). It only reads. The steps, in this
// order; the first problem is the result:
// 1. audit_trigger_problems() of the database;
// 2. the linked rows in seq order: seq, hash and prev_hash of each row;
// 3. the highest last seq of audit_chain_check (central database) for this database and table;
// 4. an unlinked row that is older than the limit.
// The table name is never put into SQL text: each query has one fixed statement for each table.
import { sql, type Kysely } from 'kysely';
import { openAuditDatabases } from './databases.js';
import { auditHash, parseAuditLine, type AuditRow, type AuditTable } from './hash.js';
import { readLinkedRows } from './rows.js';

export type ChainReason =
  | 'hash_mismatch'
  | 'prev_hash_mismatch'
  | 'missing_row'
  | 'copy_mismatch'
  | 'trigger_missing'
  | 'unlinked_row_too_old';

export interface ChainCheckResult {
  status: 'ok' | 'broken';
  checkedRows: number; // the linked rows read before the first problem
  lastSeq: number | null; // the seq of the last of those rows
  firstBrokenSeq: number | null;
  oldestUnlinkedId: string | null; // a bigint as text
  reason: ChainReason | null;
  triggerTable: string | null; // the table of a trigger_missing result (plan change P6)
}

export interface ChainCheckOptions {
  url: string; // CENTRAL_DATABASE_URL (login prb_app)
  database: string; // 'prb_central' or 'prb_drive_<code>'
  table: AuditTable;
  unlinkedMaxAgeMinutes?: number; // default 60
}

const PAGE_ROWS = 1000;
const ZERO_HASH = '0'.repeat(64);
const DEFAULT_MAX_AGE_MINUTES = 60;

interface Walk {
  checkedRows: number;
  lastSeq: bigint | null;
}

function result(walk: Walk, fields: Partial<ChainCheckResult>): ChainCheckResult {
  return {
    status: 'broken',
    checkedRows: walk.checkedRows,
    lastSeq: walk.lastSeq === null ? null : Number(walk.lastSeq),
    firstBrokenSeq: null,
    oldestUnlinkedId: null,
    reason: null,
    triggerTable: null,
    ...fields,
  };
}

// Step 1. A problem of a data table is a problem of audit_change (its rows go there).
async function triggerProblem(db: Kysely<unknown>, table: AuditTable): Promise<string | undefined> {
  const problems = await sql<{
    table_name: string;
  }>`select table_name from public.audit_trigger_problems()`.execute(db);
  const forTable = (name: string): boolean =>
    table === 'audit_event' ? name === 'audit_event' : name !== 'audit_event';
  return problems.rows.find((row) => forTable(row.table_name))?.table_name;
}

// The row of the line and its hash, or null when the line cannot be read or hashed. Only a changed
// row gives null (for example a recorded_at of infinity gives a TypeError of auditHash). This is
// code without the database: no error of the connection comes from here.
function readRow(line: string): { row: AuditRow; hash: string } | null {
  try {
    const row = parseAuditLine(line);
    return { row, hash: auditHash(row) };
  } catch {
    return null;
  }
}

// Step 2. Reads pages of PAGE_ROWS rows, each in its own short transaction.
async function walkChain(
  db: Kysely<unknown>,
  table: AuditTable,
  walk: Walk,
): Promise<Partial<ChainCheckResult> | undefined> {
  let prevHash = ZERO_HASH;
  // The first page has no lower bound: a row with seq 0 or less (down to the lowest bigint) is not
  // in the chain, and is a problem of the first row.
  let afterSeq: bigint | null = null;
  for (;;) {
    const rows = await readLinkedRows(db, table, afterSeq, PAGE_ROWS);
    for (const linked of rows) {
      const seq = BigInt(linked.seq);
      const expected = walk.lastSeq === null ? 1n : walk.lastSeq + 1n;
      if (seq !== expected) return { reason: 'missing_row', firstBrokenSeq: Number(expected) };
      const read = readRow(linked.line);
      if (read === null || read.row.hash !== read.hash) {
        return { reason: 'hash_mismatch', firstBrokenSeq: Number(seq) };
      }
      if (read.row.prev_hash !== prevHash) {
        return { reason: 'prev_hash_mismatch', firstBrokenSeq: Number(seq) };
      }
      prevHash = read.hash;
      walk.lastSeq = seq;
      walk.checkedRows += 1;
    }
    if (rows.length < PAGE_ROWS) return undefined;
    afterSeq = walk.lastSeq;
  }
}

// Step 3. The highest last seq of the earlier checks of this database and table, or null.
async function expectedLastSeq(
  central: Kysely<unknown>,
  database: string,
  table: AuditTable,
): Promise<bigint | null> {
  const found = await sql<{ last: string | null }>`select max(last_seq)::text as last
    from public.audit_chain_check
    where database_name = ${database} and table_name = ${table}`.execute(central);
  const last = found.rows[0]?.last ?? null;
  return last === null ? null : BigInt(last);
}

// Step 4. The lowest id of the unlinked rows whose recorded_at is older than the database time
// minus the limit.
async function oldUnlinkedId(
  db: Kysely<unknown>,
  table: AuditTable,
  minutes: number,
): Promise<string | undefined> {
  const found =
    table === 'audit_event'
      ? await sql<{ id: string }>`select id::text as id from public.audit_event
          where seq is null
            and recorded_at < pg_catalog.now() - ${minutes}::float8 * interval '1 minute'
          order by id limit 1`.execute(db)
      : await sql<{ id: string }>`select id::text as id from public.audit_change
          where seq is null
            and recorded_at < pg_catalog.now() - ${minutes}::float8 * interval '1 minute'
          order by id limit 1`.execute(db);
  return found.rows[0]?.id;
}

async function runSteps(
  central: Kysely<unknown>,
  db: Kysely<unknown>,
  options: ChainCheckOptions,
): Promise<ChainCheckResult> {
  const { database, table } = options;
  const walk: Walk = { checkedRows: 0, lastSeq: null };

  const triggerTable = await triggerProblem(db, table);
  if (triggerTable !== undefined) {
    return result(walk, { reason: 'trigger_missing', triggerTable });
  }

  const chainProblem = await walkChain(db, table, walk);
  if (chainProblem !== undefined) return result(walk, chainProblem);

  const expected = await expectedLastSeq(central, database, table);
  const read = walk.lastSeq ?? 0n;
  if (expected !== null && expected > read) {
    return result(walk, { reason: 'missing_row', firstBrokenSeq: Number(read + 1n) });
  }

  const minutes = options.unlinkedMaxAgeMinutes ?? DEFAULT_MAX_AGE_MINUTES;
  const oldestUnlinkedId = await oldUnlinkedId(db, table, minutes);
  if (oldestUnlinkedId !== undefined) {
    return result(walk, { reason: 'unlinked_row_too_old', oldestUnlinkedId });
  }
  return result(walk, { status: 'ok' });
}

// Each pool of the check is closed, also on an error. An error of the close does not hide the
// error of the check.
export async function checkAuditChain(options: ChainCheckOptions): Promise<ChainCheckResult> {
  const databases = openAuditDatabases(options.url);
  let checked: ChainCheckResult;
  try {
    const ref = await databases.find(options.database);
    if (ref === undefined) throw new Error('unknown_audit_database');
    checked = await runSteps(databases.central, databases.open(ref), options);
  } catch (error) {
    await databases.close().catch(() => undefined);
    throw error;
  }
  await databases.close();
  return checked;
}
