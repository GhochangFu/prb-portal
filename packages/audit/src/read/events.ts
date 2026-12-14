// The read functions of audit_event for the audit log view (R1-28). Each statement is 1 fixed
// text in the sql tag, and each request value is a parameter. The order is recorded_at from new to
// old, then id from high to low; the index (recorded_at, id) of 0013 / 0009 serves it.
import { sql, type Kysely, type RawBuilder } from 'kysely';
import type {
  AuditEventDetail,
  AuditEventFilter,
  AuditEventRow,
  AuditReadPosition,
} from './types.js';

// The columns of a list item.
const ROW_COLUMNS = sql`id::text as "id",
  pg_catalog.to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "recordedAt",
  actor_id as "actorId", actor_role as "actorRole", action as "action",
  object_type as "objectType", object_id as "objectId", pg_catalog.host(ip) as "ip",
  device as "device", reason as "reason", order_no as "orderNo", request_id as "requestId",
  seq is not null as "linked"`;

// The columns of a detail: the list columns, the link columns and the JSON texts.
const DETAIL_COLUMNS = sql`${ROW_COLUMNS}, seq::text as "seq", prev_hash as "prevHash",
  hash as "hash",
  pg_catalog.to_char(linked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "linkedAt",
  db_user as "dbUser", txid::text as "txid", old_value::text as "oldValueText",
  new_value::text as "newValueText"`;

// The filter. The object ID is compared only when the object type is given.
function where(filter: AuditEventFilter): RawBuilder<unknown> {
  const objectId = filter.objectType === null ? null : filter.objectId;
  return sql`recorded_at >= ${filter.from}::timestamptz
    and recorded_at < ${filter.to}::timestamptz
    and (${filter.actorId}::text is null or actor_id = ${filter.actorId}::text)
    and (${filter.actorRole}::text is null or actor_role = ${filter.actorRole}::text)
    and (${filter.action}::text is null or action = ${filter.action}::text)
    and (${filter.objectType}::text is null or object_type = ${filter.objectType}::text)
    and (${objectId}::text is null or object_id = ${objectId}::text)`;
}

// The rows after the position (null: from the first row).
function after(position: AuditReadPosition): RawBuilder<unknown> {
  const time = position === null ? null : position.recordedAt;
  const id = position === null ? null : position.id;
  return sql`(${time}::timestamptz is null
    or (recorded_at, id) < (${time}::timestamptz, ${id}::bigint))`;
}

// The statement of 1 page of the list (also for an explain in a test).
export function listAuditEventsQuery(
  filter: AuditEventFilter,
  position: AuditReadPosition,
  limit: number,
): RawBuilder<AuditEventRow> {
  return sql<AuditEventRow>`select ${ROW_COLUMNS} from public.audit_event
    where ${where(filter)} and ${after(position)}
    order by recorded_at desc, id desc limit ${limit}`;
}

export async function listAuditEvents(
  db: Kysely<unknown>,
  filter: AuditEventFilter,
  position: AuditReadPosition,
  limit: number,
): Promise<AuditEventRow[]> {
  const result = await listAuditEventsQuery(filter, position, limit).execute(db);
  return result.rows;
}

// The detail of 1 row, or undefined. id: the text of a bigint.
export async function findAuditEvent(
  db: Kysely<unknown>,
  id: string,
): Promise<AuditEventDetail | undefined> {
  const result = await sql<AuditEventDetail>`select ${DETAIL_COLUMNS} from public.audit_event
    where id = ${id}::bigint`.execute(db);
  return result.rows[0];
}

// The count of the rows of the filter, but not more than max.
export async function countAuditEvents(
  db: Kysely<unknown>,
  filter: AuditEventFilter,
  max: number,
): Promise<number> {
  const result = await sql<{ n: number }>`select pg_catalog.count(*)::int as "n"
    from (select 1 from public.audit_event where ${where(filter)} limit ${max}) t`.execute(db);
  return result.rows[0]?.n ?? 0;
}

// 1 batch of the export: the rows of the list order with the link columns and the JSON texts.
export async function exportAuditEvents(
  db: Kysely<unknown>,
  filter: AuditEventFilter,
  position: AuditReadPosition,
  limit: number,
): Promise<AuditEventDetail[]> {
  const result = await sql<AuditEventDetail>`select ${DETAIL_COLUMNS} from public.audit_event
    where ${where(filter)} and ${after(position)}
    order by recorded_at desc, id desc limit ${limit}`.execute(db);
  return result.rows;
}
