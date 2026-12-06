import { sql, type Kysely, type Transaction } from 'kysely';
import { validateAuditContext, type AuditContext } from './context.js';

// A JSON value as the text of a jsonb parameter (null for no value). A value that is not JSON (a
// BigInt, a circular object) throws a TypeError.
function jsonText(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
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
export interface WithAuditOptions {
  isolationLevel?: 'read committed';
}

export async function withAudit<DB, T>(
  db: Kysely<DB>,
  context: AuditContext,
  fn: (trx: Transaction<DB>) => Promise<T>,
  options: WithAuditOptions = {},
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

    await sql`insert into public.audit_event (actor_id, actor_role, action, object_type, object_id,
        old_value, new_value, ip, device, reason, order_no, request_id)
      values (${event.actorId}, ${ctx.actorRole}, ${ctx.action}, ${event.objectType},
        ${event.objectId}, ${event.oldValue}::jsonb, ${event.newValue}::jsonb, ${ctx.ip}::inet,
        ${event.device}, ${event.reason}, ${event.orderNo}, ${event.requestId})`.execute(trx);
    return result;
  });
}
