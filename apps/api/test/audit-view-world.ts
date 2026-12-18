// The world W of the audit view tests of the admin group (R1-28): the staff world of R1-07 with the
// ready drives kpsi26 and wbpc26, the registry rows wbps26 (creating) and wbx26 (failed), the
// other drives of state A failed, the accounts of the test-case file, and the seed helpers of
// planner decision D16. Before each test: the 2 id sequences of each database are 1,000,000 or
// more (never back), the audit tables and audit_chain_check are empty (as the superuser with
// session_replication_role = replica), and kpc26 is not in drive_database. The seed rows have
// fixed ids below 1,000,000. This file is test support (no test).
import type { AddressInfo } from 'node:net';
import type { Server as HttpServer } from 'node:http';
import { driveDb } from '@prb/test-world';
import { testPassword } from '@prb/testing';
import { beforeEach } from 'vitest';
import {
  Q8,
  Q9,
  SEEDS,
  useStaffWorld,
  type ApiApp,
  type Seeded,
  type StaffAccountSeed,
  type StaffWorld,
} from './staff-world.js';

export const CENTRAL_DB = 'prb_central';
export const AUDIT = '/admin/v1/audit';
export const EVENTS = `${AUDIT}/events`;
export const EXPORT = `${AUDIT}/export`;
export const CHAINS = `${AUDIT}/chains`;
export const R4 = 'from=2026-12-08T06:00:00.000Z&to=2026-12-08T10:00:00.000Z';
export const SEQUENCE_FLOOR = 1_000_000;
export const C1 = '11111111-1111-4111-8111-111111111111';
export const C2 = '22222222-2222-4222-8222-222222222222';

export const READY_DRIVES = ['kpsi26', 'wbpc26'] as const;
const UNREADY_DRIVES = [
  ['wbps26', 'creating'],
  ['wbx26', 'failed'],
] as const;
// The drives of state A that are not in W: the world gives them state failed.
const OTHER_DRIVES = ['drive_a', 'drive_b'] as const;
const CLOSED_DRIVE = 'kpc26';

export type AuditViewName = 'SA1' | 'SA2' | 'SB' | 'PA1' | 'PA2' | 'PU1' | 'PU4';

const ACCOUNT_SEEDS: Record<AuditViewName, StaffAccountSeed> = {
  SA1: SEEDS.SA1,
  SA2: SEEDS.SA2,
  SB: {
    email: 'sb@prb.example.test',
    name: 'সৌরভ পাল',
    role: 'super_admin',
    password: Q9,
    enrolled: true,
    grants: [],
  },
  PA1: { ...SEEDS.PA1, name: 'ANITA ROY' },
  PA2: {
    email: 'pa2@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    password: testPassword('staff'),
    enrolled: false,
    grants: [],
    mustChange: true,
  },
  PU1: SEEDS.PU1,
  PU4: {
    email: 'pu4@prb.example.test',
    name: 'MOUMITA SEN',
    role: 'prb_user',
    password: Q8,
    enrolled: true,
    grants: [{ code: 'duplicate.check', driveCode: null }],
  },
};

export interface SeedEvent {
  id: number;
  recordedAt: string; // ISO 8601 (microseconds allowed)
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
  unlinked?: boolean;
}

export interface SeedChange {
  id: number;
  recordedAt: string;
  actorId?: string | null;
  actorRole?: string | null;
  tableName?: string; // default 'application'
  operation?: string; // default 'INSERT'
  rowKey?: string | null; // JSON text
  oldRow?: string | null; // JSON text
  newRow?: string | null; // JSON text
  ip?: string | null;
  device?: string | null;
  reason?: string | null;
  orderNo?: string | null;
  requestId?: string | null;
  unlinked?: boolean;
}

export interface SeedCheck {
  databaseName: string;
  tableName: string;
  checkedAt: string;
  status: 'ok' | 'broken' | 'unavailable';
  reason?: string | null;
  checkedRows?: number | string | null;
  lastSeq?: number | string | null;
  firstBrokenSeq?: number | string | null;
  firstCheckedSeq?: number | string | null; // R1-43
}

// R1-65: a row of audit_anchor_run (seedRuns). A value that is not named is null; runId is 1 new
// value for the call when it is not named.
export interface SeedRun {
  runId?: string;
  runAt: string;
  databaseName: string | null;
  tableName: string | null;
  status: string;
  lastSeq?: number | string | null;
  errorCode?: string | null;
}

export interface BulkOptions {
  firstId: number;
  count: number;
  from: string; // the time of the first row; the rows are spread evenly up to `to` (not in)
  to: string;
  newValueBytes?: number; // new_value {"k": "<n × x>"}
  roleEvery?: number; // 1 row in n has actor_role prb_admin, the others candidate
}

export interface AuditViewWorld extends StaffWorld {
  // M (1 app for each test, made at the first call) at T0.
  app(): Promise<ApiApp>;
  account(name: AuditViewName): Promise<Seeded>;
  // id(X): the staff_account.id of the account.
  id(name: AuditViewName): Promise<string>;
  // The session of the account on M (PA2: after the enrolment, before the password change).
  signedIn(name: AuditViewName): Promise<{ m: ApiApp; seeded: Seeded; cookie: string }>;
  resetAudit(): Promise<void>;
  seedEvents(db: string, rows: readonly SeedEvent[]): Promise<void>; // 'central' or a drive code
  seedChanges(db: string, rows: readonly SeedChange[]): Promise<void>;
  seedBulk(db: string, options: BulkOptions): Promise<void>;
  seedChecks(rows: readonly SeedCheck[]): Promise<void>;
  // R1-65: inserts the rows of audit_anchor_run as the superuser, in 1 transaction (the triggers
  // run).
  seedRuns(rows: readonly SeedRun[]): Promise<void>;
  seedAE(): Promise<void>;
  seedAD(): Promise<void>;
  seedINJ(): Promise<void>;
  addClosedDrive(code: 'kpc26'): Promise<void>;
  dbNow(): Promise<Date>;
  listen(): Promise<{ origin: string; close(): Promise<void> }>;
}

export function databaseOf(db: string): string {
  return db === 'central' ? CENTRAL_DB : driveDb(db);
}

// The ids of the items of a list answer.
export function ids(res: { body: unknown }): string[] {
  return (res.body as { items: { id: string }[] }).items.map((item) => item.id);
}

// Registers the hooks of the test file (on the hooks of useStaffWorld).
export function useAuditViewWorld(): () => AuditViewWorld {
  const staff = useStaffWorld({ drives: [...READY_DRIVES] });
  let world: AuditViewWorld | undefined;

  beforeEach(async () => {
    const base = staff();
    const audit = base.pg;
    await audit.guardOff(CENTRAL_DB, async (c) => {
      await c.query('delete from public.drive_database where drive_code = $1', [CLOSED_DRIVE]);
      for (const [code, state] of UNREADY_DRIVES) {
        await c.query(
          'insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5) on conflict (drive_code) do update set state = excluded.state',
          [code, audit.host, audit.port, driveDb(code), state],
        );
      }
      await c.query(
        "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
        [[...OTHER_DRIVES]],
      );
      await c.query(
        "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
        [[...READY_DRIVES]],
      );
    });

    let m: Promise<ApiApp> | undefined;
    const accounts = new Map<AuditViewName, Promise<Seeded>>();

    const insertEvents = async (database: string, rows: readonly SeedEvent[]): Promise<void> => {
      if (rows.length === 0) return;
      await audit.guardOff(database, async (c) => {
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
    };

    const insertChanges = async (database: string, rows: readonly SeedChange[]): Promise<void> => {
      if (rows.length === 0) return;
      await audit.guardOff(database, async (c) => {
        for (const row of rows) {
          await c.query(
            "insert into public.audit_change (id, recorded_at, db_user, txid, actor_id, actor_role, table_name, operation, row_key, old_row, new_row, ip, device, reason, order_no, request_id) values ($1::bigint, $2::timestamptz, 'prb_app', 1000, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::inet, $11, $12, $13, $14)",
            [
              row.id,
              row.recordedAt,
              row.actorId ?? null,
              row.actorRole === undefined ? 'system' : row.actorRole,
              row.tableName ?? 'application',
              row.operation ?? 'INSERT',
              row.rowKey ?? null,
              row.oldRow ?? null,
              row.newRow ?? null,
              row.ip === undefined ? '203.0.113.7' : row.ip,
              row.device === undefined ? 'prb-test/1.0' : row.device,
              row.reason ?? null,
              row.orderNo ?? null,
              row.requestId ?? null,
            ],
          );
        }
      });
    };

    const w: AuditViewWorld = {
      ...base,
      app() {
        m ??= base.m();
        return m;
      },
      account(name) {
        let seeded = accounts.get(name);
        if (seeded === undefined) {
          seeded = base.seedAccount(ACCOUNT_SEEDS[name]);
          accounts.set(name, seeded);
        }
        return seeded;
      },
      async id(name) {
        return (await w.account(name)).account.id;
      },
      async signedIn(name) {
        const app = await w.app();
        const seeded = await w.account(name);
        const cookie = ACCOUNT_SEEDS[name].enrolled
          ? await base.login(app, seeded)
          : (await base.enrol(app, seeded)).cookie;
        return { m: app, seeded, cookie };
      },
      async resetAudit() {
        for (const database of [CENTRAL_DB, ...READY_DRIVES.map(driveDb)]) {
          await audit.guardOff(database, async (c) => {
            await c.query(
              'select pg_catalog.setval($1::regclass, greatest($2::bigint, (select last_value from public.audit_event_id_seq)))',
              ['public.audit_event_id_seq', SEQUENCE_FLOOR],
            );
            await c.query(
              'select pg_catalog.setval($1::regclass, greatest($2::bigint, (select last_value from public.audit_change_id_seq)))',
              ['public.audit_change_id_seq', SEQUENCE_FLOOR],
            );
            await c.query('truncate public.audit_event, public.audit_change');
            if (database === CENTRAL_DB) {
              await c.query('truncate public.audit_chain_check, public.audit_anchor_run');
            }
          });
        }
      },
      async seedEvents(db, rows) {
        const database = databaseOf(db);
        await insertEvents(
          database,
          rows.filter((row) => row.unlinked !== true),
        );
        await audit.link(database);
        await insertEvents(
          database,
          rows.filter((row) => row.unlinked === true),
        );
      },
      async seedChanges(db, rows) {
        const database = databaseOf(db);
        await insertChanges(
          database,
          rows.filter((row) => row.unlinked !== true),
        );
        await audit.link(database);
        await insertChanges(
          database,
          rows.filter((row) => row.unlinked === true),
        );
      },
      async seedBulk(db, options) {
        const span = Date.parse(options.to) - Date.parse(options.from);
        const stepMicros = Math.floor((span * 1000) / options.count);
        await audit.guardOff(databaseOf(db), (c) =>
          c.query(
            "insert into public.audit_event (id, recorded_at, db_user, txid, actor_id, actor_role, action, object_type, object_id, new_value, ip, device) select g, $3::timestamptz + ((g - $1::bigint) * $4::bigint) * interval '1 microsecond', 'prb_app', 1000, 'bulk-' || g::text, case when $5::int > 0 and g % $5::int = 0 then 'prb_admin' else 'candidate' end, 'test.bulk', 'application', 'A-' || g::text, case when $6::int > 0 then pg_catalog.jsonb_build_object('k', pg_catalog.repeat('x', $6::int)) else null end, '203.0.113.7'::inet, 'prb-test/1.0' from pg_catalog.generate_series($1::bigint, $1::bigint + $2::bigint - 1) g",
            [
              options.firstId,
              options.count,
              options.from,
              stepMicros,
              options.roleEvery ?? 0,
              options.newValueBytes ?? 0,
            ],
          ),
        );
      },
      async seedChecks(rows) {
        await base.central(async (c) => {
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
        await base.central(async (c) => {
          await c.query('begin');
          try {
            const id = await c.query<{ id: string }>('select gen_random_uuid()::text as id');
            const runId = id.rows[0]?.id ?? '';
            for (const row of rows) {
              await c.query(
                'insert into public.audit_anchor_run (run_id, run_at, database_name, table_name, status, last_seq, error_code) values ($1::uuid, $2::timestamptz, $3, $4, $5, $6::bigint, $7)',
                [
                  row.runId ?? runId,
                  row.runAt,
                  row.databaseName,
                  row.tableName,
                  row.status,
                  row.lastSeq ?? null,
                  row.errorCode ?? null,
                ],
              );
            }
            await c.query('commit');
          } catch (error) {
            await c.query('rollback').catch(() => undefined);
            throw error;
          }
        });
      },
      async seedAE() {
        const [pa1, sa1, pu1] = await Promise.all([w.id('PA1'), w.id('SA1'), w.id('PU1')]);
        await w.seedEvents('central', [
          {
            id: 101,
            recordedAt: '2026-12-08T07:00:00.000Z',
            actorId: pa1,
            actorRole: 'prb_admin',
            action: 'dashboard.statistics_read',
            objectType: 'drive',
            objectId: 'kpsi26',
            requestId: 'req-e1',
          },
          {
            id: 102,
            recordedAt: '2026-12-08T08:00:00.000Z',
            actorId: sa1,
            actorRole: 'super_admin',
            action: 'staff.role_change',
            objectType: 'staff',
            objectId: pu1,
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
        await w.seedEvents('kpsi26', [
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
      async seedINJ() {
        const sa1 = await w.id('SA1');
        await w.seedEvents('central', [
          {
            id: 107,
            recordedAt: '2026-12-08T06:30:00.000Z',
            actorId: sa1,
            actorRole: 'super_admin',
            action: 'staff.read',
            objectType: 'staff',
            objectId: '-2+3',
            reason: '=HYPERLINK("http://evil.example","x")',
            device: '+1 555',
            orderNo: '@SUM(A1)',
            requestId: '＠cmd',
          },
          {
            id: 108,
            recordedAt: '2026-12-08T06:40:00.000Z',
            actorId: sa1,
            actorRole: 'super_admin',
            action: 'staff.read',
            reason: 'a,"b"\r\nc',
          },
        ]);
      },
      async addClosedDrive(code) {
        await audit.guardOff(CENTRAL_DB, (c) =>
          c.query(
            "insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, '127.0.0.1', 1, $2, 'ready') on conflict (drive_code) do update set host = excluded.host, port = excluded.port, state = excluded.state",
            [code, driveDb(code)],
          ),
        );
      },
      async dbNow() {
        return base.central(async (c) => {
          const result = await c.query<{ now: Date }>('select now() as now');
          const row = result.rows[0];
          if (row === undefined) throw new Error('no time');
          return row.now;
        });
      },
      async listen() {
        const app = await w.app();
        const server = app.app.getHttpServer() as HttpServer;
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        return {
          origin: `http://127.0.0.1:${String(port)}`,
          close: () =>
            new Promise<void>((resolve) => {
              if (!server.listening) {
                resolve();
                return;
              }
              server.close(() => {
                resolve();
              });
              server.closeAllConnections();
            }),
        };
      },
    };
    await w.resetAudit();
    world = w;
  });

  return () => {
    if (world === undefined) throw new Error('the audit view world runs only in a test');
    return world;
  };
}
