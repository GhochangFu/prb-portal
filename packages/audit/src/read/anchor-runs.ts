// R1-65: the run rows of the anchor job for the chain status of the audit view. For each chain
// (database, table): the run_at of its newest 'anchored' row and the status of its newest row.
// 1 statement with 2 lateral reads for each chain on the 2 indexes of audit_anchor_run (plan D8),
// so the read time does not grow with the number of run rows, and 1 statement is 1 snapshot. A
// run_failed row has no database and no table: it belongs to no chain. The run table is not a
// source of truth (the write-once anchors are); no chain check reads it.
import { sql, type Kysely, type RawBuilder } from 'kysely';

export type AuditChainRunStatus = 'anchored' | 'skipped' | 'unavailable' | 'failed' | 'not_put';

export interface AuditAnchorRunLast {
  databaseName: string;
  tableName: string;
  lastAnchorAt: string | null; // run_at of the newest anchored row; 3 decimals, Z
  lastRunStatus: AuditChainRunStatus | null; // status of the newest row of the chain
}

export interface AuditChainKey {
  database: string;
  table: string;
}

// The statement of the read. The 2 arrays are parameters; the answer has 1 row for each chain, in
// the order of the chains.
export function lastAnchorRunsQuery(
  chains: readonly AuditChainKey[],
): RawBuilder<AuditAnchorRunLast> {
  const databases = chains.map((chain) => chain.database);
  const tables = chains.map((chain) => chain.table);
  return sql<AuditAnchorRunLast>`select c.database_name as "databaseName",
      c.table_name as "tableName",
      pg_catalog.to_char(a.run_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        as "lastAnchorAt",
      l.status as "lastRunStatus"
    from rows from (pg_catalog.unnest(${databases}::text[]), pg_catalog.unnest(${tables}::text[]))
      with ordinality as c(database_name, table_name, n)
    left join lateral (select r.run_at from public.audit_anchor_run r
        where r.database_name = c.database_name and r.table_name = c.table_name
          and r.status = 'anchored'
        order by r.run_at desc, r.id desc limit 1) a on true
    left join lateral (select r.status from public.audit_anchor_run r
        where r.database_name = c.database_name and r.table_name = c.table_name
        order by r.run_at desc, r.id desc limit 1) l on true
    order by c.n`;
}

export async function readLastAnchorRuns(
  central: Kysely<unknown>,
  chains: readonly AuditChainKey[],
): Promise<AuditAnchorRunLast[]> {
  if (chains.length === 0) return [];
  const result = await lastAnchorRunsQuery(chains).execute(central);
  return result.rows.map((row) => ({
    databaseName: row.databaseName,
    tableName: row.tableName,
    lastAnchorAt: row.lastAnchorAt,
    lastRunStatus: row.lastRunStatus,
  }));
}
