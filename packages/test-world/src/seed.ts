// Linked audit rows for the test setup ("valid rows of the test setup" of the test-case file),
// written with the guard off: no trigger runs, so this code gives each column.
import type pg from 'pg';
import type { AuditWorld } from './world.js';

export type AuditTable = 'audit_event' | 'audit_change';

export interface SeedRow {
  seq: number;
  linkedAt: string; // a timestamptz text
  recordedAt?: string; // default: linkedAt
  values?: Record<string, unknown>; // the other columns (actor, action, rows, ...)
}

const ZERO_HASH = '0'.repeat(64);

// The columns that a table needs, when the caller does not give them.
const DEFAULTS: Record<AuditTable, Record<string, unknown>> = {
  audit_event: { actor_role: 'system', action: 'test.seed' },
  audit_change: { table_name: 'application', operation: 'INSERT' },
};

// One fixed statement for each table (the table name is never put into SQL text).
async function nextId(admin: pg.Client, table: AuditTable): Promise<string> {
  const result =
    table === 'audit_event'
      ? await admin.query<{ id: string }>(
          "select pg_catalog.nextval('public.audit_event_id_seq')::text as id",
        )
      : await admin.query<{ id: string }>(
          "select pg_catalog.nextval('public.audit_change_id_seq')::text as id",
        );
  return result.rows[0]?.id ?? '';
}

// The hash of the row with the highest seq, or 64 times 0.
async function lastHash(admin: pg.Client, table: AuditTable): Promise<string> {
  const result =
    table === 'audit_event'
      ? await admin.query<{ hash: string }>(
          'select hash from public.audit_event where seq is not null order by seq desc limit 1',
        )
      : await admin.query<{ hash: string }>(
          'select hash from public.audit_change where seq is not null order by seq desc limit 1',
        );
  return result.rows[0]?.hash ?? ZERO_HASH;
}

// Inserts the row (a JSON object of its columns) and returns it as to_jsonb(row)::text.
async function insertRow(admin: pg.Client, table: AuditTable, row: string): Promise<string> {
  const result =
    table === 'audit_event'
      ? await admin.query<{ line: string }>(
          'insert into public.audit_event select * from pg_catalog.jsonb_populate_record(null::public.audit_event, $1::jsonb) returning pg_catalog.to_jsonb(audit_event)::text as line',
          [row],
        )
      : await admin.query<{ line: string }>(
          'insert into public.audit_change select * from pg_catalog.jsonb_populate_record(null::public.audit_change, $1::jsonb) returning pg_catalog.to_jsonb(audit_change)::text as line',
          [row],
        );
  return result.rows[0]?.line ?? '';
}

// Inserts linked rows with the guard off, in one transaction, in seq order. Each row gets its id
// from the sequence of the table, `seq` as given, db_user prb_app, txid 1000 + seq, and continues
// the chain from the highest seq of the table. The hash is the hash of the line (to_jsonb(row)::
// text in time zone UTC) that the caller computes. The row is first inserted with a
// placeholder hash to read back its line, then that insert is rolled back to a savepoint and the
// row is inserted with its hash: no audit row is updated.
export async function seedLinkedRows(
  world: AuditWorld,
  database: string,
  table: AuditTable,
  rows: readonly SeedRow[],
  hash: (line: string) => string | Promise<string>,
): Promise<void> {
  const ordered = [...rows].sort((a, b) => a.seq - b.seq);
  await world.guardOff(database, async (admin) => {
    await admin.query('begin');
    try {
      await admin.query("select pg_catalog.set_config('TimeZone', 'UTC', true)");
      let prev = await lastHash(admin, table);
      for (const seed of ordered) {
        const row = {
          ...DEFAULTS[table],
          recorded_at: seed.recordedAt ?? seed.linkedAt,
          db_user: 'prb_app',
          txid: 1000 + seed.seq,
          ...seed.values,
          id: await nextId(admin, table),
          seq: seed.seq,
          prev_hash: prev,
          linked_at: seed.linkedAt,
        };
        await admin.query('savepoint seed_row');
        const line = await insertRow(admin, table, JSON.stringify({ ...row, hash: ZERO_HASH }));
        await admin.query('rollback to savepoint seed_row');
        const rowHash = await hash(line);
        await insertRow(admin, table, JSON.stringify({ ...row, hash: rowHash }));
        prev = rowHash;
      }
      await admin.query('commit');
    } catch (error) {
      await admin.query('rollback').catch(() => undefined);
      throw error;
    }
  });
}
