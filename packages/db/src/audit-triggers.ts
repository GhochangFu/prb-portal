// The data triggers of the audit log (design 14.2). The runner calls ensureAuditTriggers after
// each migration file: each new data table gets its triggers, and a file that turns a trigger off
// fails. The SQL functions are in migration 0002.
import { sql, type Transaction } from 'kysely';
import { MigrationError } from './errors.js';

export async function ensureAuditTriggers(
  trx: Transaction<unknown>,
  migration: string,
): Promise<void> {
  // Before migration 0002 the database has no audit functions.
  const found = await sql<{
    present: boolean;
  }>`select to_regprocedure('public.audit_ensure_triggers()') is not null as present`.execute(trx);
  if (found.rows[0]?.present !== true) return;

  await sql`select public.audit_ensure_triggers()`.execute(trx);
  const problems = await sql<{
    table_name: string;
    problem: string;
  }>`select table_name, problem from public.audit_trigger_problems()`.execute(trx);
  if (problems.rows.length > 0) throw new MigrationError('audit_trigger_disabled', { migration });
}
