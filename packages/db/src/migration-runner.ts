// Runs migration files in one transaction, with a history table, checksums and one lock.
import { sql, type Kysely, type Transaction } from 'kysely';
import {
  AUDIT_MIGRATION,
  DELETE_GUARD_MIGRATION,
  ensureAuditTriggers,
  REDACTION_STEPS,
  redactionDigestOf,
} from './audit-triggers.js';
import { MigrationError } from './errors.js';
import type { MigrationFile } from './migration-files.js';
import { controlsTransaction } from './migration-scan.js';
import { executeMigrationSql } from './migration-sql.js';

const LOGIN_REFUSED = new Set(['28P01', '28000', '42501']);

// Sets the 7 audit context settings of withAudit to '' (no value) for the rest of the transaction.
async function clearAuditContext(trx: Transaction<unknown>): Promise<void> {
  await sql`select pg_catalog.set_config('prb.actor_id', '', true),
    pg_catalog.set_config('prb.actor_role', '', true),
    pg_catalog.set_config('prb.ip', '', true),
    pg_catalog.set_config('prb.device', '', true),
    pg_catalog.set_config('prb.request_id', '', true),
    pg_catalog.set_config('prb.reason', '', true),
    pg_catalog.set_config('prb.order_no', '', true)`.execute(trx);
}

export function sqlStateOf(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return undefined;
}

function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

// The login must be a member of prb_owner. Call it before any other statement.
export async function assertMigrationLogin<T>(db: Kysely<T>): Promise<void> {
  let ok: boolean | undefined;
  try {
    const result = await sql<{
      ok: boolean;
    }>`select pg_has_role(session_user, 'prb_owner', 'MEMBER') as ok`.execute(db);
    ok = result.rows[0]?.ok;
  } catch (error) {
    const state = sqlStateOf(error);
    if (state !== undefined && LOGIN_REFUSED.has(state)) {
      throw new MigrationError('not_migration_login');
    }
    throw error;
  }
  if (ok !== true) throw new MigrationError('not_migration_login');
}

export interface RunHooks {
  // Runs in the transaction, after the lock and before the first file.
  before?(trx: Transaction<unknown>): Promise<void>;
  // Runs in the transaction, after the last file.
  after?(trx: Transaction<unknown>): Promise<void>;
}

// Lock + role + lock timeout, then fn, in one transaction. Read committed, whatever the default
// of the server or the role: the select of the lock would take the snapshot of repeatable read
// before the wait, and a waiting runner would read an old history.
export async function inSchemaChange<T>(
  db: Kysely<unknown>,
  fn: (trx: Transaction<unknown>) => Promise<T>,
): Promise<T> {
  try {
    return await db
      .transaction()
      .setIsolationLevel('read committed')
      .execute(async (trx) => {
        await sql`set local lock_timeout = '60s'`.execute(trx);
        await sql`select pg_advisory_xact_lock(7262, 1)`.execute(trx);
        await sql`set local role prb_owner`.execute(trx);
        await sql`set local lock_timeout = '5s'`.execute(trx);
        return fn(trx);
      });
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    if (sqlStateOf(error) === '55P03') {
      const detail = messageOf(error);
      throw new MigrationError('lock_timeout', {
        sqlState: '55P03',
        ...(detail === undefined ? {} : { detail }),
      });
    }
    throw error;
  }
}

interface HistoryRow {
  name: string;
  checksum: string;
}

export async function runMigrations(
  db: Kysely<unknown>,
  files: readonly MigrationFile[],
  hooks?: RunHooks,
): Promise<{ applied: string[] }> {
  return inSchemaChange(db, async (trx) => {
    await sql`
      create table if not exists schema_migration (
        name       text        not null,
        checksum   text        not null,
        applied_by text        not null default session_user,
        applied_at timestamptz not null default now(),
        constraint schema_migration_pkey primary key (name),
        constraint schema_migration_checksum_check check (checksum ~ '^[0-9a-f]{64}$')
      )`.execute(trx);
    await sql`revoke all on schema_migration from public, prb_app, prb_read`.execute(trx);

    const history = (
      await sql<HistoryRow>`select name, checksum from schema_migration order by name collate "C"`.execute(
        trx,
      )
    ).rows;
    const byName = new Map(files.map((file) => [file.name, file]));
    for (const row of history) {
      const file = byName.get(row.name);
      if (file === undefined) {
        throw new MigrationError('migration_missing', { migration: row.name });
      }
      if (file.checksum !== row.checksum) {
        throw new MigrationError('migration_changed', { migration: row.name });
      }
    }

    const applied = new Set(history.map((row) => row.name));
    const pending = files.filter((file) => !applied.has(file.name));
    for (const file of pending) {
      if (controlsTransaction(file.sql)) {
        throw new MigrationError('migration_not_transactional', { migration: file.name });
      }
    }
    const last = history.at(-1)?.name;
    if (last !== undefined) {
      const late = pending.find((file) => file.name < last);
      if (late !== undefined) throw new MigrationError('migration_order', { migration: late.name });
    }
    if (pending.length === 0) return { applied: [] };

    await hooks?.before?.(trx);
    // From the audit file on, each file is checked. The history read above decides, not a table
    // that a file can change. `done`: the names of the applied files, with the file of the check.
    // Before the first redaction step, the redaction is not checked; from it on, the expected
    // digest is the digest of the newest step in `done`.
    const done = new Set(applied);
    for (const file of pending) {
      done.add(file.name);
      const auditRequired = done.has(AUDIT_MIGRATION);
      const guardRequired = done.has(DELETE_GUARD_MIGRATION);
      const redactionDigest = REDACTION_STEPS.some((step) => done.has(step.migration))
        ? redactionDigestOf(done)
        : null;
      try {
        // R1-42: the audit context of a file ends with the file. The run is 1 transaction, so a
        // set_config(..., true) of an earlier file would still be set; a later file that deletes
        // must set its own context (trigger audit_delete_guard).
        await clearAuditContext(trx);
        await executeMigrationSql(trx, file);
        // Each new data table gets its audit triggers; a file that breaks one fails.
        await ensureAuditTriggers(trx, file.name, auditRequired, guardRequired, redactionDigest);
        await sql`insert into schema_migration (name, checksum) values (${file.name}, ${file.checksum})`.execute(
          trx,
        );
      } catch (error) {
        if (error instanceof MigrationError) throw error;
        const sqlState = sqlStateOf(error);
        const detail = messageOf(error);
        throw new MigrationError(sqlState === '55P03' ? 'lock_timeout' : 'migration_failed', {
          migration: file.name,
          ...(sqlState === undefined ? {} : { sqlState }),
          ...(detail === undefined ? {} : { detail }),
        });
      }
    }
    await hooks?.after?.(trx);
    return { applied: pending.map((file) => file.name) };
  });
}
