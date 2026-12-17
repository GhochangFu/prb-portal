// The audit view helpers of the console e2e tests (R1-28, planner decision D16). Test support (no
// test). reset() makes the start of each audit test on the services of services.ts: the 2 id
// sequences of the audit tables of each database are 1,000,000 or more (never back), the audit
// tables, audit_chain_check and audit_anchor_run (R1-65) are empty (as the superuser with
// session_replication_role = replica: no trigger runs), kpc26 has its server again and the state failed, prb_app has INSERT on
// central audit_event again, and the clock of M is at T0. The seed rows have fixed ids below
// 1,000,000; a seed of audit_event is then linked by audit_link as prb_app.
import pg from 'pg';
import { control } from './control';
import { T0 } from './ports';
import { readState } from './state';
import type { World } from './world';

export const C1 = '11111111-1111-4111-8111-111111111111';
export const C2 = '22222222-2222-4222-8222-222222222222';
export const SEQUENCE_FLOOR = 1_000_000;

const CENTRAL = 'prb_central';
// The drive databases of the services (services.ts: kpc26, kpsi26 and wbpc26).
const DRIVES = ['kpc26', 'kpsi26', 'wbpc26'] as const;
const CLOSED_PORT = 1;

export interface SeedEvent {
  id: number;
  recordedAt: string;
  actorId?: string | null;
  actorRole?: string | null; // default 'system'
  action?: string; // default 'test.seed'
  objectType?: string | null;
  objectId?: string | null;
  oldValue?: string | null; // JSON text
  newValue?: string | null; // JSON text
  ip?: string | null; // default 203.0.113.7
  device?: string | null; // default prb-test/1.0
  reason?: string | null;
  orderNo?: string | null;
  requestId?: string | null;
}

export interface SeedCheck {
  databaseName: string;
  tableName: string;
  checkedAt: string;
  status: 'ok' | 'broken' | 'unavailable';
  reason?: string | null;
  checkedRows?: number | null;
  lastSeq?: number | null;
  firstBrokenSeq?: number | null;
  firstCheckedSeq?: number | null; // R1-43
}

// R1-65: a row of audit_anchor_run. A value that is not named is null.
export interface SeedRun {
  runAt: string;
  databaseName: string | null;
  tableName: string | null;
  status: string;
  lastSeq?: number | null;
  errorCode?: string | null;
}

export interface AuditE2e {
  reset(): Promise<void>;
  seedAE(): Promise<void>;
  seedAD(): Promise<void>;
  seedEvents(db: string, rows: readonly SeedEvent[]): Promise<void>;
  seedBulk(
    db: string,
    options: { firstId: number; count: number; from: string; to: string },
  ): Promise<void>;
  seedChecks(rows: readonly SeedCheck[]): Promise<void>;
  // R1-65: the rows of audit_anchor_run, all with 1 new run_id (the e2e stack has no write-once
  // store, so the test adds the rows of a run of the anchor job).
  seedRuns(rows: readonly SeedRun[]): Promise<void>;
  readyDrive(code: 'kpc26'): Promise<void>; // state 'ready' on the server of the other drives
  closeDrive(code: 'kpc26'): Promise<void>; // state 'ready', a closed port
  revokeEventInsert(): Promise<void>;
  exportEvents(): Promise<number>; // the count of central events with action 'audit.export'
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

function databaseOf(db: string): string {
  return db === 'central' ? CENTRAL : `prb_drive_${db}`;
}

// The URL of the setting with another database.
function urlOf(name: string, database: string): string {
  const url = new URL(setting(name));
  url.pathname = `/${database}`;
  return url.toString();
}

async function withClient<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  client.on('error', () => undefined);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// The superuser on the database, with no trigger (a test set-up, not a change of the portal).
function guardOff<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withClient(urlOf('PRB_E2E_ADMIN_URL', database), async (client) => {
    await client.query('set session_replication_role = replica');
    return fn(client);
  });
}

// audit_link of audit_event as prb_app (the link job of R1-03).
async function link(database: string): Promise<void> {
  await withClient(urlOf('PRB_E2E_APP_URL', database), async (client) => {
    await client.query("select audit_link('audit_event')");
  });
}

export function auditWorld(world: World): AuditE2e {
  const ids = async (): Promise<{ PA1: string; SA1: string; PU1: string }> => {
    const id = async (name: 'PA1' | 'SA1' | 'PU1'): Promise<string> => {
      try {
        return world.seeded(name).id;
      } catch {
        return (await world.seed(name)).id;
      }
    };
    return { PA1: await id('PA1'), SA1: await id('SA1'), PU1: await id('PU1') };
  };

  const audit: AuditE2e = {
    async reset() {
      for (const database of [CENTRAL, ...DRIVES.map(databaseOf)]) {
        await guardOff(database, async (c) => {
          await c.query(
            'select pg_catalog.setval($1::regclass, greatest($2::bigint, (select last_value from public.audit_event_id_seq)))',
            ['public.audit_event_id_seq', SEQUENCE_FLOOR],
          );
          await c.query(
            'select pg_catalog.setval($1::regclass, greatest($2::bigint, (select last_value from public.audit_change_id_seq)))',
            ['public.audit_change_id_seq', SEQUENCE_FLOOR],
          );
          await c.query('truncate public.audit_event, public.audit_change');
          if (database === CENTRAL) {
            await c.query('truncate public.audit_chain_check, public.audit_anchor_run');
            await c.query('grant insert on public.audit_event to prb_app');
            // kpc26: the server of the other drives, and not ready (the drives of W).
            await c.query(
              "update public.drive_database d set host = k.host, port = k.port, state = 'failed' from public.drive_database k where d.drive_code = 'kpc26' and k.drive_code = 'kpsi26'",
            );
          }
        });
      }
      await control.clock(T0);
    },
    async seedEvents(db, rows) {
      const database = databaseOf(db);
      await guardOff(database, async (c) => {
        for (const row of rows) {
          await c.query(
            "insert into public.audit_event (id, recorded_at, db_user, txid, actor_id, actor_role, action, object_type, object_id, old_value, new_value, ip, device, reason, order_no, request_id) values ($1::bigint, $2::timestamptz, 'prb_app', 1000, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::inet, $11, $12, $13, $14)",
            [
              row.id,
              row.recordedAt,
              row.actorId ?? null,
              row.actorRole === undefined ? 'system' : row.actorRole,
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
      await link(database);
    },
    async seedBulk(db, options) {
      const span = Date.parse(options.to) - Date.parse(options.from);
      const stepMicros = Math.floor((span * 1000) / options.count);
      await guardOff(databaseOf(db), (c) =>
        c.query(
          "insert into public.audit_event (id, recorded_at, db_user, txid, actor_id, actor_role, action, object_type, object_id, ip, device) select g, $3::timestamptz + ((g - $1::bigint) * $4::bigint) * interval '1 microsecond', 'prb_app', 1000, 'bulk-' || g::text, 'candidate', 'test.bulk', 'application', 'A-' || g::text, '203.0.113.7'::inet, 'prb-test/1.0' from pg_catalog.generate_series($1::bigint, $1::bigint + $2::bigint - 1) g",
          [options.firstId, options.count, options.from, stepMicros],
        ),
      );
    },
    async seedChecks(rows) {
      await guardOff(CENTRAL, async (c) => {
        for (const row of rows) {
          await c.query(
            'insert into public.audit_chain_check (database_name, table_name, checked_at, status, reason, checked_rows, last_seq, first_broken_seq, first_checked_seq) values ($1, $2, $3::timestamptz, $4, $5, $6, $7, $8, $9)',
            [
              row.databaseName,
              row.tableName,
              row.checkedAt,
              row.status,
              row.reason ?? null,
              row.checkedRows ?? null,
              row.lastSeq ?? null,
              row.firstBrokenSeq ?? null,
              row.firstCheckedSeq ?? null,
            ],
          );
        }
      });
    },
    async seedRuns(rows) {
      await guardOff(CENTRAL, async (c) => {
        const id = await c.query<{ id: string }>('select gen_random_uuid()::text as id');
        for (const row of rows) {
          await c.query(
            'insert into public.audit_anchor_run (run_id, run_at, database_name, table_name, status, last_seq, error_code) values ($1::uuid, $2::timestamptz, $3, $4, $5, $6, $7)',
            [
              id.rows[0]?.id,
              row.runAt,
              row.databaseName,
              row.tableName,
              row.status,
              row.lastSeq ?? null,
              row.errorCode ?? null,
            ],
          );
        }
      });
    },
    async readyDrive(code) {
      await guardOff(CENTRAL, (c) =>
        c.query("update public.drive_database set state = 'ready' where drive_code = $1", [code]),
      );
    },
    async seedAE() {
      const id = await ids();
      await audit.seedEvents('central', [
        {
          id: 101,
          recordedAt: '2026-12-08T07:00:00.000Z',
          actorId: id.PA1,
          actorRole: 'prb_admin',
          action: 'dashboard.statistics_read',
          objectType: 'drive',
          objectId: 'kpsi26',
          requestId: 'req-e1',
        },
        {
          id: 102,
          recordedAt: '2026-12-08T08:00:00.000Z',
          actorId: id.SA1,
          actorRole: 'super_admin',
          action: 'staff.role_change',
          objectType: 'staff',
          objectId: id.PU1,
          oldValue: '{"role":"prb_user"}',
          newValue: '{"role":"prb_admin"}',
          reason: 'Order 12/2026',
          orderNo: 'PRB/12/2026',
          ip: '203.0.113.8',
        },
        {
          id: 103,
          recordedAt: '2026-12-08T09:00:00.000Z',
          actorId: C1,
          actorRole: 'candidate',
          action: 'profile.aadhaar_set',
          objectType: 'candidate',
          objectId: C1,
          oldValue: '{"aadhaar":null}',
          newValue: '{"aadhaar":{"redacted":true,"changed":true}}',
          ip: '198.51.100.9',
        },
        {
          id: 104,
          recordedAt: '2026-12-08T09:30:00.000Z',
          actorId: 'audit-chain-check',
          actorRole: 'system',
          action: 'audit.chain_check',
          ip: null,
          device: null,
        },
        {
          id: 105,
          recordedAt: '2026-12-08T09:50:00.000Z',
          actorId: null,
          actorRole: 'anonymous',
          action: 'account.register',
          objectType: 'candidate',
          objectId: C2,
          newValue: JSON.stringify({ name: 'শেখ রহমান'.normalize('NFC') }),
          reason: 'ভুল তথ্য সংশোধন'.normalize('NFC'),
        },
      ]);
    },
    async seedAD() {
      await audit.seedEvents('kpsi26', [
        {
          id: 1,
          recordedAt: '2026-12-08T08:30:00.000Z',
          actorId: C1,
          actorRole: 'candidate',
          action: 'application.draft_saved',
          objectType: 'application',
          objectId: 'A-0001',
          newValue: '{"step":2}',
        },
        {
          id: 2,
          recordedAt: '2026-12-08T09:40:00.000Z',
          actorId: C1,
          actorRole: 'candidate',
          action: 'application.file_link_issued',
          objectType: 'candidate',
          objectId: C1,
          newValue:
            '{"slot":"photo","uploadId":"abcdefghijklmnopqrstuvwxyz","contentType":"image/jpeg","sizeBytes":51200}',
        },
      ]);
    },
    async closeDrive(code) {
      await guardOff(CENTRAL, (c) =>
        c.query(
          "update public.drive_database set port = $2, state = 'ready' where drive_code = $1",
          [code, CLOSED_PORT],
        ),
      );
    },
    async revokeEventInsert() {
      await guardOff(CENTRAL, (c) => c.query('revoke insert on public.audit_event from prb_app'));
    },
    exportEvents: () =>
      guardOff(CENTRAL, async (c) => {
        const result = await c.query<{ count: number }>(
          "select count(*)::int as count from public.audit_event where action = 'audit.export'",
        );
        return result.rows[0]?.count ?? 0;
      }),
  };
  return audit;
}
