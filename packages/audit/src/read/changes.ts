// The read functions of audit_change for the audit log view (R1-28, lead decision Q1). Each
// statement is 1 fixed text in the sql tag, and each request value is a parameter. The order is
// the order of events.ts.
import { sql, type Kysely, type RawBuilder } from 'kysely';
import type {
  AuditChangeDetail,
  AuditChangeFilter,
  AuditChangeRow,
  AuditReadPosition,
} from './types.js';

// The columns of a list item.
const ROW_COLUMNS = sql`id::text as "id",
  pg_catalog.to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "recordedAt",
  actor_id as "actorId", actor_role as "actorRole", table_name as "tableName",
  operation as "operation", row_key::text as "rowKeyText", pg_catalog.host(ip) as "ip",
  device as "device", reason as "reason", order_no as "orderNo", request_id as "requestId",
  db_user as "dbUser", seq is not null as "linked"`;

// The columns of a detail: the list columns, the link columns and the JSON texts.
const DETAIL_COLUMNS = sql`${ROW_COLUMNS}, seq::text as "seq", prev_hash as "prevHash",
  hash as "hash",
  pg_catalog.to_char(linked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "linkedAt",
  txid::text as "txid", old_row::text as "oldRowText", new_row::text as "newRowText"`;

// The filter. rowId: row_key is a JSON object with exactly 1 key, and the text value of that key
// is equal to rowId.
function where(filter: AuditChangeFilter): RawBuilder<unknown> {
  return sql`recorded_at >= ${filter.from}::timestamptz
    and recorded_at < ${filter.to}::timestamptz
    and (${filter.actorId}::text is null or actor_id = ${filter.actorId}::text)
    and (${filter.actorRole}::text is null or actor_role = ${filter.actorRole}::text)
    and (${filter.tableName}::text is null or table_name = ${filter.tableName}::text)
    and (${filter.operation}::text is null or operation = ${filter.operation}::text)
    and (${filter.rowId}::text is null or (pg_catalog.jsonb_typeof(row_key) = 'object'
      and (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(row_key)) = 1
      and (select e.value from pg_catalog.jsonb_each_text(row_key) e limit 1) = ${filter.rowId}::text))`;
}

// The rows after the position (null: from the first row).
function after(position: AuditReadPosition): RawBuilder<unknown> {
  const time = position === null ? null : position.recordedAt;
  const id = position === null ? null : position.id;
  return sql`(${time}::timestamptz is null
    or (recorded_at, id) < (${time}::timestamptz, ${id}::bigint))`;
}

// The statement of 1 page of the list.
export function listAuditChangesQuery(
  filter: AuditChangeFilter,
  position: AuditReadPosition,
  limit: number,
): RawBuilder<AuditChangeRow> {
  return sql<AuditChangeRow>`select ${ROW_COLUMNS} from public.audit_change
    where ${where(filter)} and ${after(position)}
    order by recorded_at desc, id desc limit ${limit}`;
}

export async function listAuditChanges(
  db: Kysely<unknown>,
  filter: AuditChangeFilter,
  position: AuditReadPosition,
  limit: number,
): Promise<AuditChangeRow[]> {
  const result = await listAuditChangesQuery(filter, position, limit).execute(db);
  return result.rows;
}

// The detail of 1 row, or undefined. id: the text of a bigint.
export async function findAuditChange(
  db: Kysely<unknown>,
  id: string,
): Promise<AuditChangeDetail | undefined> {
  const result = await sql<AuditChangeDetail>`select ${DETAIL_COLUMNS} from public.audit_change
    where id = ${id}::bigint`.execute(db);
  return result.rows[0];
}

// The count of the rows of the filter, but not more than max.
export async function countAuditChanges(
  db: Kysely<unknown>,
  filter: AuditChangeFilter,
  max: number,
): Promise<number> {
  const result = await sql<{ n: number }>`select pg_catalog.count(*)::int as "n"
    from (select 1 from public.audit_change where ${where(filter)} limit ${max}) t`.execute(db);
  return result.rows[0]?.n ?? 0;
}

// 1 batch of the export: the rows of the list order with the link columns and the JSON texts.
export async function exportAuditChanges(
  db: Kysely<unknown>,
  filter: AuditChangeFilter,
  position: AuditReadPosition,
  limit: number,
): Promise<AuditChangeDetail[]> {
  const result = await sql<AuditChangeDetail>`select ${DETAIL_COLUMNS} from public.audit_change
    where ${where(filter)} and ${after(position)}
    order by recorded_at desc, id desc limit ${limit}`.execute(db);
  return result.rows;
}
