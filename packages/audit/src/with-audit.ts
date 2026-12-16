import { sql, type Kysely, type Transaction } from 'kysely';
import { validateAuditContext, type AuditContext } from './context.js';

// True when the value is plain JSON: null, a boolean, a finite number, a string, an array or a
// plain object (prototype Object.prototype or null) of such values. `path` holds the arrays and
// objects above the value: a circular value is not JSON.
function isPlainJson(value: unknown, path: Set<object>): boolean {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || path.has(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  const isArray = Array.isArray(value);
  if (!isArray && proto !== Object.prototype && proto !== null) return false;
  path.add(value);
  const items: unknown[] = isArray
    ? Array.from(value as unknown[])
    : Object.values(value as Record<string, unknown>);
  const ok = items.every((item) => isPlainJson(item, path));
  path.delete(value);
  return ok;
}

// A JSON value as the text of a jsonb parameter (null for no value). A value that is not plain
// JSON throws a TypeError: JSON.stringify would drop it (a function, undefined), change it (a Map
// gives {}, NaN gives null, a Date gives a string) or fail (a BigInt, a circular object).
function jsonText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (!isPlainJson(value, new Set())) throw new TypeError('audit_value_not_json');
  return JSON.stringify(value);
}

// An optional text of the context: '' is no value (SQL null), as in the trigger, which stores
// nullif(current_setting('prb.*'), '').
function text(value: string | null | undefined): string | null {
  return value === undefined || value === '' ? null : value;
}

// One transaction (design 14.2). It sets the 7 settings of the actor context for this transaction
// only (pooled connections), runs fn, then inserts 1 audit_event row. The data triggers read the
// settings for the audit_change rows. An error of fn or of the insert rolls back all of it. fn is
// not called when the context is bad (also when a value is not JSON). Each value is a parameter.
// The database sets id, recorded_at, db_user and txid of the audit_event row. With the option
// isolationLevel, the transaction has that level, whatever the default of the database or login.
// With the option newValue, the new_value of the audit_event row is made from the result of fn.
// Then context.newValue is not used. A value that is not plain JSON throws a TypeError after fn,
// and the transaction rolls back. With the option objectId (R1-16 P8), the object_id of the
// audit_event row is made from the result of fn (for example the id of a new row).
export interface WithAuditOptions<T = unknown> {
  // repeatable read: 1 snapshot for all reads of fn (R1-25, the helpdesk detail).
  isolationLevel?: 'read committed' | 'repeatable read';
  // The new_value of the audit_event row, made from the result of fn. When it is given,
  // context.newValue is not used. The value must be plain JSON, as context.newValue.
  newValue?: (result: T) => unknown;
  // The object_id of the audit_event row, made from the result of fn. When it is given,
  // context.objectId is not used. '' gives no value (SQL null). An error of it rolls back.
  objectId?: (result: T) => string;
}

export async function withAudit<DB, T>(
  db: Kysely<DB>,
  context: AuditContext,
  fn: (trx: Transaction<DB>) => Promise<T>,
  options: WithAuditOptions<T> = {},
): Promise<T> {
  const ctx = validateAuditContext(context);
  const event = {
    actorId: text(ctx.actorId),
    objectType: text(ctx.objectType),
    objectId: text(ctx.objectId),
    oldValue: jsonText(ctx.oldValue),
    newValue: jsonText(ctx.newValue),
    device: text(ctx.device),
    reason: text(ctx.reason),
    orderNo: text(ctx.orderNo),
    requestId: text(ctx.requestId),
  };
  const transaction =
    options.isolationLevel === undefined
      ? db.transaction()
      : db.transaction().setIsolationLevel(options.isolationLevel);
  return transaction.execute(async (trx) => {
    await sql`select
      pg_catalog.set_config('prb.actor_id', ${event.actorId ?? ''}, true),
      pg_catalog.set_config('prb.actor_role', ${ctx.actorRole}, true),
      pg_catalog.set_config('prb.ip', ${ctx.ip ?? ''}, true),
      pg_catalog.set_config('prb.device', ${event.device ?? ''}, true),
      pg_catalog.set_config('prb.request_id', ${event.requestId ?? ''}, true),
      pg_catalog.set_config('prb.reason', ${event.reason ?? ''}, true),
      pg_catalog.set_config('prb.order_no', ${event.orderNo ?? ''}, true)`.execute(trx);

    const result = await fn(trx);
    const newValue =
      options.newValue === undefined ? event.newValue : jsonText(options.newValue(result));
    const objectId =
      options.objectId === undefined ? event.objectId : text(options.objectId(result));

    await sql`insert into public.audit_event (actor_id, actor_role, action, object_type, object_id,
        old_value, new_value, ip, device, reason, order_no, request_id)
      values (${event.actorId}, ${ctx.actorRole}, ${ctx.action}, ${event.objectType},
        ${objectId}, ${event.oldValue}::jsonb, ${newValue}::jsonb, ${ctx.ip}::inet,
        ${event.device}, ${event.reason}, ${event.orderNo}, ${event.requestId})`.execute(trx);
    return result;
  });
}
