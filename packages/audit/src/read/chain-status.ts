// The chain status of the audit log view (R1-28, lead decision Q2): the last check of each audit
// chain from audit_chain_check of the central database. The admin group reads no write-once store.
// R1-65: the last anchor time of each chain comes from the run rows of the anchor job
// (audit_anchor_run, read by read/anchor-runs.ts): 'not_recorded' when the chain has no anchored
// row, 'stale' when the last anchor is more than ANCHOR_STALE_MS older than the read time, else
// 'recent'. R1-43: the last check has firstCheckedSeq (first_checked_seq of audit_chain_check).
import { sql, type Kysely } from 'kysely';
import type { AuditAnchorRunLast, AuditChainKey, AuditChainRunStatus } from './anchor-runs.js';
import type { AuditReadDatabase } from './databases.js';

// 2 hours: the value of the anchor_missing rule of the chain check (open question Q2 of R1-65).
export const ANCHOR_STALE_MS = 2 * 60 * 60 * 1000;

export interface AuditChainCheck {
  databaseName: string;
  tableName: string;
  checkedAt: string; // 3 decimals, Z
  status: 'ok' | 'broken' | 'unavailable';
  reason: string | null;
  // bigint columns as decimal text: a value above 2^53 keeps each digit (no JavaScript number).
  checkedRows: string | null;
  lastSeq: string | null;
  firstBrokenSeq: string | null;
  // R1-43: the first seq of a windowed check; null for a check without a window (R1-41).
  firstCheckedSeq: string | null;
}

interface CheckRow {
  databaseName: string;
  tableName: string;
  checkedAt: string;
  status: AuditChainCheck['status'];
  reason: string | null;
  checkedRows: string | null;
  lastSeq: string | null;
  firstBrokenSeq: string | null;
  firstCheckedSeq: string | null;
}

// For each (database_name, table_name): the row with the newest checked_at, then the highest id.
// In "C" order of database_name, then table_name.
export async function readLastChainChecks(central: Kysely<unknown>): Promise<AuditChainCheck[]> {
  const result = await sql<CheckRow>`select distinct on (database_name collate "C",
      table_name collate "C")
    database_name as "databaseName", table_name as "tableName",
    pg_catalog.to_char(checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "checkedAt",
    status as "status", reason as "reason", checked_rows::text as "checkedRows",
    last_seq::text as "lastSeq", first_broken_seq::text as "firstBrokenSeq",
    first_checked_seq::text as "firstCheckedSeq"
    from public.audit_chain_check
    order by database_name collate "C", table_name collate "C", checked_at desc, id desc`.execute(
    central,
  );
  return result.rows.map((row) => ({
    databaseName: row.databaseName,
    tableName: row.tableName,
    checkedAt: row.checkedAt,
    status: row.status,
    reason: row.reason,
    checkedRows: row.checkedRows,
    lastSeq: row.lastSeq,
    firstBrokenSeq: row.firstBrokenSeq,
    firstCheckedSeq: row.firstCheckedSeq,
  }));
}

export interface AuditChainEntry {
  database: string;
  driveCode: string | null;
  table: string;
  lastAnchorAt: string | null;
  anchorState: 'not_recorded' | 'recent' | 'stale';
  lastRunStatus: AuditChainRunStatus | null;
  lastCheck: Omit<AuditChainCheck, 'databaseName' | 'tableName'> | null;
}

export interface AuditChainStatus {
  anchorSource: 'run_table';
  chains: AuditChainEntry[];
}

const TABLES = ['audit_event', 'audit_change'] as const;

function lastCheckOf(check: AuditChainCheck | undefined): AuditChainEntry['lastCheck'] {
  if (check === undefined) return null;
  return {
    checkedAt: check.checkedAt,
    status: check.status,
    reason: check.reason,
    checkedRows: check.checkedRows,
    lastSeq: check.lastSeq,
    firstBrokenSeq: check.firstBrokenSeq,
    firstCheckedSeq: check.firstCheckedSeq,
  };
}

function compareC(a: string, b: string): number {
  if (a === b) return 0;
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

const keyOf = (database: string, table: string): string => `${database}\u0000${table}`;

// The checks of the chains that have no entry of a ready database (for example an orphan), in
// "C" order.
function otherChecks(databases: AuditReadDatabase[], checks: AuditChainCheck[]): AuditChainCheck[] {
  const used = new Set<string>();
  for (const database of databases) {
    for (const table of TABLES) used.add(keyOf(database.database, table));
  }
  const others = new Map<string, AuditChainCheck>();
  for (const check of checks) {
    const key = keyOf(check.databaseName, check.tableName);
    if (!used.has(key)) others.set(key, check);
  }
  return [...others.values()].sort(
    (a, b) => compareC(a.databaseName, b.databaseName) || compareC(a.tableName, b.tableName),
  );
}

// The chains of the answer, in its order: for each ready database audit_event, then
// audit_change; then the chains of the other check rows.
export function auditChainKeys(
  databases: AuditReadDatabase[],
  checks: AuditChainCheck[],
): AuditChainKey[] {
  const keys: AuditChainKey[] = [];
  for (const database of databases) {
    for (const table of TABLES) keys.push({ database: database.database, table });
  }
  for (const check of otherChecks(databases, checks)) {
    keys.push({ database: check.databaseName, table: check.tableName });
  }
  return keys;
}

function anchorStateOf(lastAnchorAt: string | null, readAt: Date): AuditChainEntry['anchorState'] {
  if (lastAnchorAt === null) return 'not_recorded';
  return readAt.getTime() - Date.parse(lastAnchorAt) > ANCHOR_STALE_MS ? 'stale' : 'recent';
}

// For each database in its order: 1 entry for audit_event, then 1 for audit_change. Then 1 entry
// for each check of a chain that has no entry (for example an orphan), in "C" order, with
// driveCode null. Run rows add no entry. readAt: the clock of the admin group.
export function buildChainStatus(
  databases: AuditReadDatabase[],
  checks: AuditChainCheck[],
  runs: AuditAnchorRunLast[],
  readAt: Date,
): AuditChainStatus {
  const checkByKey = new Map<string, AuditChainCheck>();
  for (const check of checks) checkByKey.set(keyOf(check.databaseName, check.tableName), check);
  const runByKey = new Map<string, AuditAnchorRunLast>();
  for (const run of runs) runByKey.set(keyOf(run.databaseName, run.tableName), run);
  const entry = (database: string, driveCode: string | null, table: string): AuditChainEntry => {
    const key = keyOf(database, table);
    const run = runByKey.get(key);
    const lastAnchorAt = run?.lastAnchorAt ?? null;
    return {
      database,
      driveCode,
      table,
      lastAnchorAt,
      anchorState: anchorStateOf(lastAnchorAt, readAt),
      lastRunStatus: run?.lastRunStatus ?? null,
      lastCheck: lastCheckOf(checkByKey.get(key)),
    };
  };
  const chains: AuditChainEntry[] = [];
  for (const database of databases) {
    for (const table of TABLES) chains.push(entry(database.database, database.driveCode, table));
  }
  for (const check of otherChecks(databases, checks)) {
    chains.push(entry(check.databaseName, null, check.tableName));
  }
  return { anchorSource: 'run_table', chains };
}
