import { sql, type Kysely, type Transaction } from 'kysely';
import { validateAuditContext, type AuditContext } from './context.js';

// A JSON value as the text of a jsonb parameter (null for no value).
function jsonText(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

// One transaction (design 14.2). It sets the 7 settings of the actor context for this transaction
// only (pooled connections), runs fn, then inserts 1 audit_event row. The data triggers read the
// settings for the audit_change rows. An error of fn or of the insert rolls back all of it. fn is
// not called when the context is bad. Each value is a parameter. The database sets id,
// recorded_at, db_user and txid of the audit_event row.
export async function withAudit<DB, T>(
  db: Kysely<DB>,
  context: AuditContext,
  fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  const ctx = validateAuditContext(context);
  return db.transaction().execute(async (trx) => {
    await sql`select
      pg_catalog.set_config('prb.actor_id', ${ctx.actorId ?? ''}, true),
      pg_catalog.set_config('prb.actor_role', ${ctx.actorRole}, true),
      pg_catalog.set_config('prb.ip', ${ctx.ip ?? ''}, true),
      pg_catalog.set_config('prb.device', ${ctx.device ?? ''}, true),
      pg_catalog.set_config('prb.request_id', ${ctx.requestId ?? ''}, true),
      pg_catalog.set_config('prb.reason', ${ctx.reason ?? ''}, true),
      pg_catalog.set_config('prb.order_no', ${ctx.orderNo ?? ''}, true)`.execute(trx);

    const result = await fn(trx);

    await sql`insert into public.audit_event (actor_id, actor_role, action, object_type, object_id,
        old_value, new_value, ip, device, reason, order_no, request_id)
      values (${ctx.actorId ?? null}, ${ctx.actorRole}, ${ctx.action}, ${ctx.objectType ?? null},
        ${ctx.objectId ?? null}, ${jsonText(ctx.oldValue)}::jsonb, ${jsonText(ctx.newValue)}::jsonb,
        ${ctx.ip}::inet, ${ctx.device ?? null}, ${ctx.reason ?? null}, ${ctx.orderNo ?? null},
        ${ctx.requestId ?? null})`.execute(trx);
    return result;
  });
}
