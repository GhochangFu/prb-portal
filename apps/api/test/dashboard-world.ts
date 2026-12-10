// The world W of the dashboard tests of the admin group (R1-24): the staff world of R1-07 with the
// drives kpc26, kpsi26 and wbpc26 (state ready), the registry rows wbps26 (creating) and wbx26
// (failed), the statistics seed ST of the test-case file, and the accounts PA1 (ANITA ROY), PA2,
// PU4 and SB. Before each test: no statistics row and no run row, the drive states of E, and the
// SELECT of prb_app on the statistics rows (TC-R1-24-52 takes it away).
import { withAudit, type AuditContext } from '@prb/audit';
import { testPassword } from '@prb/testing';
import { sql, type Kysely, type Transaction } from 'kysely';
import type pg from 'pg';
import { beforeEach } from 'vitest';
import {
  Q8,
  Q9,
  SEEDS,
  useStaffWorld,
  type ApiApp,
  type Row,
  type Seeded,
  type StaffAccountSeed,
  type StaffWorld,
} from './staff-world.js';

const CENTRAL = 'prb_central';

export const DRIVES = '/admin/v1/dashboard/drives';
export const stats = (code: string): string => `${DRIVES}/${code}/statistics`;

// The drives of E: 3 ready drives, 1 drive that is created and 1 that failed.
export const READY_DRIVES = ['kpc26', 'kpsi26', 'wbpc26'] as const;
const UNREADY_DRIVES = [
  ['wbps26', 'creating'],
  ['wbx26', 'failed'],
] as const;
// The drives of state A of the test world that are not in E: the world gives them state failed,
// so that the list of the ready drives is the list of E.
const OTHER_DRIVES = ['drive_a', 'drive_b'] as const;

export interface StatisticRow {
  stage: string | null;
  state: string | null;
  category: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
  application_count: number;
}

export function statRow(
  stage: string | null,
  state: string | null,
  category: string | null,
  gender: string | null,
  district: string | null,
  post: string | null,
  application_count: number,
): StatisticRow {
  return { stage, state, category, gender, district, post, application_count };
}

// ST of the test-case file.
export const ST_KPSI26: StatisticRow[] = [
  statRow('application', 'submitted', 'GEN', 'M', 'DJL', 'SI', 120),
  statRow('application', 'submitted', 'SC', 'F', 'KOL', 'SI', 35),
  statRow('application', 'draft', 'GEN', 'F', 'KOL', 'SI', 7),
  statRow('application', 'draft', null, null, null, null, 3),
];
export const ST_WBPC26: StatisticRow[] = [
  statRow('application', 'submitted', 'OBC-A', 'M', 'DJL', 'Constable', 1234567),
];

export const KPSI26_BODY = {
  driveCode: 'kpsi26',
  calculatedAt: '2026-12-08T09:59:30.000Z',
  applications: 165,
  byStage: [{ value: 'application', count: 165 }],
  byState: [
    { value: 'submitted', count: 155 },
    { value: 'draft', count: 10 },
  ],
  byCategory: [
    { value: 'GEN', count: 127 },
    { value: 'SC', count: 35 },
    { value: null, count: 3 },
  ],
  byGender: [
    { value: 'M', count: 120 },
    { value: 'F', count: 42 },
    { value: null, count: 3 },
  ],
  byDistrict: [
    { value: 'DJL', count: 120 },
    { value: 'KOL', count: 42 },
    { value: null, count: 3 },
  ],
  byPost: [
    { value: 'SI', count: 162 },
    { value: null, count: 3 },
  ],
};

export const LISTS = [
  'byStage',
  'byState',
  'byCategory',
  'byGender',
  'byDistrict',
  'byPost',
] as const;

export type DashboardName = 'SA1' | 'SB' | 'PA1' | 'PA2' | 'PU1' | 'PU4';

// The accounts of the test-case file for R1-24.
const DASHBOARD_SEEDS: Record<DashboardName, StaffAccountSeed> = {
  SA1: SEEDS.SA1,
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
    password: testPassword('staff'), // F2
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
    grants: [
      { code: 'duplicate.check', driveCode: null },
      { code: 'helpdesk.search', driveCode: 'wbpc26' },
    ],
  },
};

export interface DashboardWorld extends StaffWorld {
  appDb: Kysely<unknown>; // prb_central as prb_app
  account(name: DashboardName): Promise<Seeded>;
  // M (or the given app) and the session of the account after the login (PA2: after the
  // enrolment, before the password change).
  signedIn(
    name: DashboardName,
    app?: ApiApp,
  ): Promise<{ m: ApiApp; seeded: Seeded; cookie: string }>;
  // A change of the statistics rows with no trigger (a test reset, not a change of the portal).
  reset<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>;
  writeRows(drive: string, rows: readonly StatisticRow[]): Promise<void>;
  writeRun(
    drive: string,
    calculatedAt: string,
    applications: number,
    groups: number,
  ): Promise<void>;
  statisticRows(): Promise<Row[]>; // the rows of the 2 statistics tables, read as the superuser
}

// The insert of the rows as the R1-04 job writes them (in its transaction, as prb_app).
export async function insertRows(
  trx: Transaction<unknown>,
  drive: string,
  rows: readonly StatisticRow[],
): Promise<void> {
  for (const one of rows) {
    await sql`insert into public.drive_statistic
        (drive_code, stage, state, category, gender, district, post, application_count)
      values (${drive}, ${one.stage}, ${one.state}, ${one.category}, ${one.gender},
        ${one.district}, ${one.post}, ${one.application_count})`.execute(trx);
  }
}

export async function upsertRun(
  trx: Transaction<unknown>,
  drive: string,
  calculatedAt: string,
  applications: number,
  groups: number,
): Promise<void> {
  await sql`insert into public.drive_statistic_run
      (drive_code, calculated_at, application_count, group_count)
    values (${drive}, ${calculatedAt}::timestamptz, ${applications}, ${groups})
    on conflict (drive_code) do update
      set calculated_at = excluded.calculated_at, application_count = excluded.application_count,
        group_count = excluded.group_count`.execute(trx);
}

// The lock of the statistics job of the drive (lockDriveStatistics of @prb/summary).
export async function lockStatistics(trx: Transaction<unknown>, drive: string): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(7264, pg_catalog.hashtext(${drive}))`.execute(
    trx,
  );
}

// The audit context of the writes of the test as the job (the context of the R1-04 job).
export const JOB_CONTEXT: AuditContext = {
  actorId: 'drive-statistics',
  actorRole: 'system',
  ip: null,
  action: 'drive_statistics.calculate',
  objectType: 'drive',
};

// ST: the rows and the run rows of kpsi26 and wbpc26.
export async function seedST(w: DashboardWorld): Promise<void> {
  await w.writeRows('kpsi26', ST_KPSI26);
  await w.writeRun('kpsi26', '2026-12-08T09:59:30.000Z', 165, 4);
  await w.writeRows('wbpc26', ST_WBPC26);
  await w.writeRun('wbpc26', '2026-12-08T09:59:40.000Z', 1234567, 1);
}

// Registers the hooks of the test file (on the hooks of useStaffWorld).
export function useDashboardWorld(): () => DashboardWorld {
  const staff = useStaffWorld({ drives: [...READY_DRIVES] });
  let appDb: Kysely<unknown> | undefined;
  let world: DashboardWorld | undefined;

  beforeEach(async () => {
    const base = staff();
    appDb ??= base.pg.appDb(CENTRAL);
    const db = appDb;
    const reset = <T>(fn: (client: pg.Client) => Promise<T>): Promise<T> =>
      base.pg.guardOff(CENTRAL, fn);
    await reset(async (c) => {
      await c.query('delete from public.drive_statistic');
      await c.query('delete from public.drive_statistic_run');
      await c.query('grant select on public.drive_statistic to prb_app');
      for (const [code, state] of UNREADY_DRIVES) {
        await c.query(
          'insert into public.drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5) on conflict (drive_code) do update set state = excluded.state',
          [code, base.pg.host, base.pg.port, `prb_drive_${code}`, state],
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

    const w: DashboardWorld = {
      ...base,
      appDb: db,
      account: (name) => base.seedAccount(DASHBOARD_SEEDS[name]),
      async signedIn(name, app) {
        const m = app ?? (await base.m());
        const seeded = await w.account(name);
        const cookie = DASHBOARD_SEEDS[name].enrolled
          ? await base.login(m, seeded)
          : (await base.enrol(m, seeded)).cookie;
        return { m, seeded, cookie };
      },
      reset,
      async writeRows(drive, rows) {
        await withAudit(db, { ...JOB_CONTEXT, objectId: drive }, (trx) =>
          insertRows(trx, drive, rows),
        );
      },
      async writeRun(drive, calculatedAt, applications, groups) {
        await withAudit(db, { ...JOB_CONTEXT, objectId: drive }, (trx) =>
          upsertRun(trx, drive, calculatedAt, applications, groups),
        );
      },
      statisticRows: () =>
        base.central(async (c) => {
          const rows = await c.query<Row>(
            'select id::text as id, drive_code, stage, state, category, gender, district, post, application_count from public.drive_statistic order by id',
          );
          const runs = await c.query<Row>(
            'select drive_code, calculated_at, application_count, group_count from public.drive_statistic_run order by drive_code',
          );
          return [...rows.rows, ...runs.rows];
        }),
    };
    world = w;
  });

  return () => {
    if (world === undefined) throw new Error('the dashboard world runs only in a test');
    return world;
  };
}
