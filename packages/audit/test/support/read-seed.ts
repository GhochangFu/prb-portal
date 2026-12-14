// A test support file (not a test) of the read functions of R1-28 (planner decision D16): it sets
// the 2 id sequences of a database to 1,000,000 or more (never back), empties the audit tables as
// the superuser with session_replication_role = replica, and writes audit rows with fixed ids
// below 1,000,000 and a given recorded_at (no trigger runs). Then audit_link of each table links
// the rows as prb_app, except the rows marked unlinked (they are written after the link).
import type { AuditWorld } from '@prb/test-world';

export const SEQUENCE_FLOOR = 1_000_000;

export interface EventSeed {
  id: number;
  recordedAt: string;
  actorId?: string | null;
  actorRole?: string | null;
  action?: string;
  objectType?: string | null;
  objectId?: string | null;
  oldValue?: string | null; // JSON text
  newValue?: string | null; // JSON text
  ip?: string | null;
  device?: string | null;
  reason?: string | null;
  orderNo?: string | null;
  requestId?: string | null;
  unlinked?: boolean;
}

export interface ChangeSeed {
  id: number;
  recordedAt: string;
  actorId?: string | null;
  actorRole?: string | null;
  tableName?: string;
  operation?: string;
  rowKey?: string | null; // JSON text
  oldRow?: string | null; // JSON text
  newRow?: string | null; // JSON text
  ip?: string | null;
  device?: string | null;
  reason?: string | null;
  unlinked?: boolean;
}

// Sets the sequences and empties both audit tables of the database.
export async function resetAuditRows(world: AuditWorld, database: string): Promise<void> {
  await world.guardOff(database, async (admin) => {
    await admin.query(
      'select pg_catalog.setval($1::regclass, greatest($2::bigint, (select last_value from public.audit_event_id_seq)))',
      ['public.audit_event_id_seq', SEQUENCE_FLOOR],
    );
    await admin.query(
      'select pg_catalog.setval($1::regclass, greatest($2::bigint, (select last_value from public.audit_change_id_seq)))',
      ['public.audit_change_id_seq', SEQUENCE_FLOOR],
    );
    await admin.query('truncate public.audit_event, public.audit_change');
  });
}

async function insertEvents(
  world: AuditWorld,
  database: string,
  rows: readonly EventSeed[],
): Promise<void> {
  if (rows.length === 0) return;
  await world.guardOff(database, async (admin) => {
    for (const row of rows) {
      await admin.query(
        `insert into public.audit_event (id, recorded_at, db_user, txid, actor_id, actor_role, action,
           object_type, object_id, old_value, new_value, ip, device, reason, order_no, request_id)
         values ($1::bigint, $2::timestamptz, 'prb_app', 1000, $3, $4, $5, $6, $7, $8::jsonb,
           $9::jsonb, $10::inet, $11, $12, $13, $14)`,
        [
          row.id,
          row.recordedAt,
          row.actorId ?? null,
          row.actorRole ?? 'system',
          row.action ?? 'test.seed',
          row.objectType ?? null,
          row.objectId ?? null,
          row.oldValue ?? null,
          row.newValue ?? null,
          row.ip === undefined ? '203.0.113.7' : row.ip,
          row.device === undefined ? 'prb-test/1.0' : row.device,
          row.reason ?? null,
          row.orderNo ?? null,
          row.requestId ?? null,
        ],
      );
    }
  });
}

async function insertChanges(
  world: AuditWorld,
  database: string,
  rows: readonly ChangeSeed[],
): Promise<void> {
  if (rows.length === 0) return;
  await world.guardOff(database, async (admin) => {
    for (const row of rows) {
      await admin.query(
        `insert into public.audit_change (id, recorded_at, db_user, txid, actor_id, actor_role,
           table_name, operation, row_key, old_row, new_row, ip, device, reason)
         values ($1::bigint, $2::timestamptz, 'prb_app', 1000, $3, $4, $5, $6, $7::jsonb, $8::jsonb,
           $9::jsonb, $10::inet, $11, $12)`,
        [
          row.id,
          row.recordedAt,
          row.actorId ?? null,
          row.actorRole ?? 'system',
          row.tableName ?? 'application',
          row.operation ?? 'INSERT',
          row.rowKey ?? null,
          row.oldRow ?? null,
          row.newRow ?? null,
          row.ip === undefined ? '203.0.113.7' : row.ip,
          row.device === undefined ? 'prb-test/1.0' : row.device,
          row.reason ?? null,
        ],
      );
    }
  });
}

// Empties the audit tables, writes the rows and links them (the unlinked rows stay unlinked).
export async function seedAudit(
  world: AuditWorld,
  database: string,
  rows: { events?: readonly EventSeed[]; changes?: readonly ChangeSeed[] },
): Promise<void> {
  await resetAuditRows(world, database);
  const events = rows.events ?? [];
  const changes = rows.changes ?? [];
  await insertEvents(
    world,
    database,
    events.filter((row) => row.unlinked !== true),
  );
  await insertChanges(
    world,
    database,
    changes.filter((row) => row.unlinked !== true),
  );
  await world.link(database);
  await insertEvents(
    world,
    database,
    events.filter((row) => row.unlinked === true),
  );
  await insertChanges(
    world,
    database,
    changes.filter((row) => row.unlinked === true),
  );
}
