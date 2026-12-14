// The chain status of the audit log view (R1-28, lead decision Q2): the last check of each audit
// chain from audit_chain_check of the central database. The admin group reads no write-once
// store, so each chain has the anchor time 'not_recorded'.
import { sql, type Kysely } from 'kysely';
import type { AuditReadDatabase } from './databases.js';

export interface AuditChainCheck {
  databaseName: string;
  tableName: string;
  checkedAt: string; // 3 decimals, Z
  status: 'ok' | 'broken' | 'unavailable';
  reason: string | null;
  checkedRows: number | null;
  lastSeq: number | null;
  firstBrokenSeq: number | null;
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
}

function numberOf(value: string | null): number | null {
  return value === null ? null : Number(value);
}

// For each (database_name, table_name): the row with the newest checked_at, then the highest id.
// In "C" order of database_name, then table_name.
export async function readLastChainChecks(central: Kysely<unknown>): Promise<AuditChainCheck[]> {
  const result = await sql<CheckRow>`select distinct on (database_name collate "C",
      table_name collate "C")
    database_name as "databaseName", table_name as "tableName",
    pg_catalog.to_char(checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "checkedAt",
    status as "status", reason as "reason", checked_rows::text as "checkedRows",
    last_seq::text as "lastSeq", first_broken_seq::text as "firstBrokenSeq"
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
    checkedRows: numberOf(row.checkedRows),
    lastSeq: numberOf(row.lastSeq),
    firstBrokenSeq: numberOf(row.firstBrokenSeq),
  }));
}

export interface AuditChainEntry {
  database: string;
  driveCode: string | null;
  table: string;
  lastAnchorAt: null;
  anchorTime: 'not_recorded';
  lastCheck: Omit<AuditChainCheck, 'databaseName' | 'tableName'> | null;
}

export interface AuditChainStatus {
  anchorSource: 'none';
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
  };
}

function compareC(a: string, b: string): number {
  if (a === b) return 0;
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

// For each database in its order: 1 entry for audit_event, then 1 for audit_change. Then 1 entry
// for each check of a chain that has no entry (for example an orphan), in "C" order, with
// driveCode null.
export function buildChainStatus(
  databases: AuditReadDatabase[],
  checks: AuditChainCheck[],
): AuditChainStatus {
  const keyOf = (database: string, table: string): string => `${database}\u0000${table}`;
  const byKey = new Map<string, AuditChainCheck>();
  for (const check of checks) byKey.set(keyOf(check.databaseName, check.tableName), check);
  const chains: AuditChainEntry[] = [];
  const used = new Set<string>();
  for (const database of databases) {
    for (const table of TABLES) {
      const key = keyOf(database.database, table);
      used.add(key);
      chains.push({
        database: database.database,
        driveCode: database.driveCode,
        table,
        lastAnchorAt: null,
        anchorTime: 'not_recorded',
        lastCheck: lastCheckOf(byKey.get(key)),
      });
    }
  }
  const others = checks
    .filter((check) => !used.has(keyOf(check.databaseName, check.tableName)))
    .sort((a, b) => compareC(a.databaseName, b.databaseName) || compareC(a.tableName, b.tableName));
  for (const check of others) {
    const key = keyOf(check.databaseName, check.tableName);
    if (used.has(key)) continue;
    used.add(key);
    chains.push({
      database: check.databaseName,
      driveCode: null,
      table: check.tableName,
      lastAnchorAt: null,
      anchorTime: 'not_recorded',
      lastCheck: lastCheckOf(check),
    });
  }
  return { anchorSource: 'none', chains };
}
