// The world W of the admin console tests (the "Shared values" of the test-case file), on the
// services of services.ts (the values PRB_E2E_* of the state file). Before each test, reset()
// makes the state E: no staff row, no statistics row, the SELECT of prb_app on drive_statistic,
// an empty Redis, the real clock of M, no fault, M and Redis running with the default settings,
// and new marks of the log files. R1-29: no publish row and no re-check row, no version above the
// versions of the start (kp_cons_2024 3, each other drive 1), and the 4 drives of drives/ failed,
// so that the drive lists of the R1-24 tests do not change. drivesWorld() makes `G1`. R1-108: no
// draft, no request and no alert, and nothing of a drive that is not in START_DRIVES.
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { openDatabase, parseConnectionUrl, withAudit, type AuditContext } from '@prb/audit';
import {
  createStaffPasswordHasher,
  enableTotp,
  encryptTotpSecret,
  insertGrant,
  insertStaffAccount,
  loadArgon2Params,
  newTotpSecret,
  setTotpSecret,
  totpCode,
  totpStepOf,
  updateStaffPassword,
  type StaffPasswordHasher,
  type StaffRole,
} from '@prb/staff';
import { testPassword } from '@prb/testing';
import type { APIResponse, Page } from '@playwright/test';
import { Redis } from 'ioredis';
import { sql, type Kysely, type Transaction } from 'kysely';
import pg from 'pg';
import { control, type StepActor } from './control';
import { BASE_HIGHEST, CONFIG_DRIVES, E2E_ORIGIN } from './ports';
import type { EditName } from './services';
import { readState } from './state';

export const ORIGIN = E2E_ORIGIN;
export const STAFF_COOKIE = '__Host-prb_staff';
export const PENDING_COOKIE = '__Host-prb_staff_pending';
export const SESSION = '/admin/v1/session';
export const SECOND_FACTOR = '/admin/v1/session/second-factor';
export const ME = '/admin/v1/me';

// The drives of E (services.ts makes the registry rows).
const READY_DRIVES = ['kpc26', 'kpsi26', 'wbpc26'];
const UNREADY_DRIVES = [
  ['wbps26', 'creating'],
  ['wbx26', 'failed'],
] as const;
const OTHER_DRIVES = ['drive_a', 'drive_b'];
// Each drive that services.ts makes at the start.
const START_DRIVES = [
  ...READY_DRIVES,
  ...UNREADY_DRIVES.map(([code]) => code),
  ...OTHER_DRIVES,
  ...CONFIG_DRIVES,
];
// The default of STAFF_FIRST_PASSWORD_TTL_SECONDS (72 h), in milliseconds.
const FIRST_PASSWORD_TTL_MS = 259_200_000;

export type SeedName =
  | 'SA1'
  | 'SA2'
  | 'SA3'
  | 'PA1'
  | 'PA2'
  | 'PA3'
  | 'PU1'
  | 'PU4'
  | 'PU5'
  | 'PU6'
  | 'PU7'
  | 'PU8'
  | 'SB'
  | 'VO1';
export type Row = Record<string, unknown>;
// A page, or a request context of its own ({ request }): its cookies are those of its context.
export type Requester = Pick<Page, 'request'>;

export interface GrantSeed {
  code: string;
  driveCode: string | null;
  boardCode?: string;
}

interface AccountSeed {
  email: string;
  name: string;
  role: StaffRole;
  enrolled: boolean;
  mustChange: boolean;
  grants: GrantSeed[];
}

export interface Seeded {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  password: string; // the first password F2 for PA2
  totpSecret: string | null; // K_<name> (base32), null when the 2FA is not enrolled
}

// The accounts of the test-case file (R1-07, R1-24, R1-29 and R1-26).
export const SEEDS: Record<SeedName, AccountSeed> = {
  SA1: {
    email: 'sa1@prb.example.test',
    name: 'RINA DAS',
    role: 'super_admin',
    enrolled: true,
    mustChange: false,
    grants: [],
  },
  SA2: {
    email: 'sa2@prb.example.test',
    name: 'TAPAS GHOSH',
    role: 'super_admin',
    enrolled: true,
    mustChange: false,
    grants: [],
  },
  SA3: {
    email: 'sa3@prb.example.test',
    name: 'সৌরভ পাল',
    role: 'super_admin',
    enrolled: true,
    mustChange: false,
    grants: [],
  },
  PA1: {
    email: 'pa1@prb.example.test',
    name: 'ANITA ROY',
    role: 'prb_admin',
    enrolled: true,
    mustChange: false,
    grants: [],
  },
  PA2: {
    email: 'pa2@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    enrolled: false,
    mustChange: true,
    grants: [],
  },
  PA3: {
    email: 'pa3@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    enrolled: true,
    mustChange: false,
    grants: [],
  },
  PU1: {
    email: 'pu1@prb.example.test',
    name: 'MITA ROY',
    role: 'prb_user',
    enrolled: true,
    mustChange: false,
    grants: [{ code: 'helpdesk.search', driveCode: 'kpsi26' }],
  },
  PU4: {
    email: 'pu4@prb.example.test',
    name: 'MOUMITA SEN',
    role: 'prb_user',
    enrolled: true,
    mustChange: false,
    grants: [
      { code: 'duplicate.check', driveCode: null },
      { code: 'helpdesk.search', driveCode: 'wbpc26' },
    ],
  },
  // R1-26: a PRB user with a duplicate grant of a drive (not the queue), and a PRB user whose only
  // grant is duplicate.check with no drive (the tests revoke it).
  PU5: {
    email: 'pu5@prb.example.test',
    name: 'PRITAM BOSE',
    role: 'prb_user',
    enrolled: true,
    mustChange: false,
    grants: [{ code: 'duplicate.review', driveCode: 'kpsi26' }],
  },
  // R1-25: a PRB user whose only grant is helpdesk.search in wbpc26.
  PU6: {
    email: 'pu6@prb.example.test',
    name: 'SUMAN BERA',
    role: 'prb_user',
    enrolled: true,
    mustChange: false,
    grants: [{ code: 'helpdesk.search', driveCode: 'wbpc26' }],
  },
  PU7: {
    email: 'pu7@prb.example.test',
    name: 'TAPAN KAR',
    role: 'prb_user',
    enrolled: true,
    mustChange: false,
    grants: [{ code: 'duplicate.check', driveCode: null }],
  },
  // R1-114: only the search of the sent messages.
  PU8: {
    email: 'pu8@prb.example.test',
    name: 'KAKALI DUTTA',
    role: 'prb_user',
    enrolled: true,
    mustChange: false,
    grants: [{ code: 'message.search', driveCode: null }],
  },
  SB: {
    email: 'sb@prb.example.test',
    name: 'সৌরভ পাল',
    role: 'super_admin',
    enrolled: true,
    mustChange: false,
    grants: [],
  },
  VO1: {
    email: 'vo1@prb.example.test',
    name: 'JOYDEEP MAITY',
    role: 'vle_operator',
    enrolled: true,
    mustChange: false,
    grants: [{ code: 'esahaj.kiosk', driveCode: 'kpsi26' }],
  },
};

// The accounts that drivesWorld() makes (the section "Shared values" of the R1-29 test-case file).
// PU1 has the grant of R1-29: helpdesk.search in kp_cons_2024.
export const DRIVE_SEED_NAMES: readonly SeedName[] = ['SA1', 'SA2', 'SA3', 'PA1', 'PA3', 'PU1'];
const DRIVE_SEEDS: Partial<Record<SeedName, AccountSeed>> = {
  PU1: { ...SEEDS.PU1, grants: [{ code: 'helpdesk.search', driveCode: 'kp_cons_2024' }] },
};

export interface StatisticRow {
  stage: string | null;
  state: string | null;
  category: string | null;
  gender: string | null;
  district: string | null;
  post: string | null;
  count: number;
}

export interface StatisticRun {
  calculatedAt: string; // ISO text
  applications: number;
  groups: number;
}

export function statRow(
  stage: string | null,
  state: string | null,
  category: string | null,
  gender: string | null,
  district: string | null,
  post: string | null,
  count: number,
): StatisticRow {
  return { stage, state, category, gender, district, post, count };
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

// 1 request line of the log of M.
export interface MRequest {
  method: string;
  path: string;
  status: number | undefined;
}

export interface World {
  reset(): Promise<void>;
  // The account of the test-case file, with the store functions of @prb/staff in withAudit (a
  // system context 'test.seed'), at the time of the clock of M.
  seed(name: SeedName): Promise<Seeded>;
  seeded(name: SeedName): Seeded; // an account that seed() made in this test
  code(name: SeedName): Promise<string>; // code(K_<name>, step of the clock of M)
  // The 2 POST calls of R1-07 (the password, then the code) through the request context of the
  // requester, with the header Origin. The session cookie is then in that context.
  logIn(requester: Requester, name: SeedName): Promise<void>;
  // POST /admin/v1/session only: the pending cookie is then in the context of the requester.
  stepOne(requester: Requester, name: SeedName, password?: string): Promise<APIResponse>;
  seedST(): Promise<void>;
  // The rows and the run row of the drive as the R1-04 job writes them (null: no run row).
  setStatistics(
    drive: string,
    rows: readonly StatisticRow[],
    run: StatisticRun | null,
  ): Promise<void>;
  // The audit helpers see only the rows of the running test (a watermark).
  auditEvents(action?: string): Promise<Row[]>;
  auditCounts(): Promise<{ event: number; change: number }>;
  revokeStatisticsRead(): Promise<void>;
  grantStatisticsRead(): Promise<void>;
  // The log lines of the running test: M (JSON objects), the console server (text lines).
  mLog(): Promise<Row[]>;
  consoleLog(): Promise<string[]>;
  mRequests(): Promise<MRequest[]>;
  redisKeys(pattern?: string): Promise<string[]>;
  central<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>; // the superuser on prb_central
  // R1-29. `G1` of the test-case file: the 4 drives of drives/ ready, the accounts of
  // DRIVE_SEED_NAMES, and version 1 of kp_si_2023, kp_cons_2024 and wbp_cons_2024 published (SA1
  // prepares and publishes, SA2 approves) with the store steps of the control server.
  drivesWorld(): Promise<void>;
  // The store steps of the publish with the seeded account as the actor.
  drivePrepare(code: string, version: number, by: SeedName): Promise<void>;
  driveApprove(code: string, version: number, by: SeedName): Promise<void>;
  drivePublish(code: string, version: number, by: SeedName): Promise<void>;
  // Records the version (the next version of the drive) with the edit of the name.
  recordEdited(code: string, version: number, edit: EditName): Promise<void>;
  // The publish row of the version, read as the superuser (undefined: no row).
  publishRow(code: string, version: number): Promise<Row | undefined>;
  // The count of the audit events of the action in the running test.
  auditCount(action: string): Promise<number>;
  // Ends each session of the account of the e-mail address in Redis. Gives the count.
  endSessions(email: string): Promise<number>;
  // TC-R1-29-79 (b), change C7: true revokes the UPDATE of prb_app on drive_config_publish as the
  // superuser (the next state change of M fails with an error of the database); false gives back
  // the column grants of migrations 0012 and 0023. reset() also gives them back.
  breakApprove(on: boolean): Promise<void>;
}

// The connections of 1 test worker.
export interface Connections {
  appDb: Kysely<unknown>; // prb_app on prb_central
  redis: Redis;
  hasher(): Promise<StaffPasswordHasher>;
  close(): Promise<void>;
}

// The context of the seed writes.
const SEED_CONTEXT: AuditContext = {
  actorId: null,
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'staff_account',
  ip: null,
};
// The context of the R1-04 job.
const JOB_CONTEXT: AuditContext = {
  actorId: 'drive-statistics',
  actorRole: 'system',
  ip: null,
  action: 'drive_statistics.calculate',
  objectType: 'drive',
};

// A value PRB_E2E_* of the state file of the services.
function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set: the setup project admin-setup did not run`);
  }
  return value;
}

function ignore(): void {
  // The errors of a closed or stopped Redis connection.
}

export function openConnections(): Connections {
  const appDb = openDatabase<unknown>(parseConnectionUrl(setting('PRB_E2E_APP_URL')), 2);
  const redis = new Redis(setting('PRB_E2E_REDIS_URL'));
  redis.on('error', ignore);
  let hasher: Promise<StaffPasswordHasher> | undefined;
  return {
    appDb,
    redis,
    hasher: () => (hasher ??= createStaffPasswordHasher(loadArgon2Params({ NODE_ENV: 'test' }))),
    async close() {
      redis.disconnect();
      await appDb.destroy();
    },
  };
}

// A superuser client of prb_central for the time of fn.
async function asAdmin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: setting('PRB_E2E_ADMIN_URL') });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// The size of the file in bytes (0 when it does not exist).
async function sizeOf(file: string): Promise<number> {
  try {
    return (await stat(file)).size;
  } catch {
    return 0;
  }
}

// The lines of the file after the byte offset.
async function linesAfter(file: string, offset: number): Promise<string[]> {
  const bytes = await readFile(file).catch(() => Buffer.alloc(0));
  return bytes
    .subarray(offset)
    .toString('utf8')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

// Gives back the UPDATE grant of prb_app on drive_config_publish: the columns of migration 0012
// and the 3 withdraw columns of migration 0023 (R1-56). A revoke of the table UPDATE also removes
// these column grants, so the grant names each column.
async function grantPublishUpdate(c: pg.Client): Promise<void> {
  await c.query(
    'grant update (state, content_hash, prepared_by, prepared_at, decided_by, decided_at, refusal_reason, published_by, published_at, live_at, superseded_at, withdrawn_by, withdrawn_at, withdrawal_reason) on public.drive_config_publish to prb_app',
  );
}

/** R1-108: removes each draft with its requests. The client runs no trigger. */
export async function clearDrafts(c: pg.Client): Promise<void> {
  await c.query('delete from public.drive_config_record_request');
  await c.query('delete from public.drive_config_draft_writer');
  await c.query('delete from public.drive_config_draft_test_set');
  await c.query('delete from public.drive_config_draft');
}

// Removes the registry row and the database of each drive that a test made. The database can be
// there with no row, when the operator step stopped.
async function dropNewDrives(c: pg.Client): Promise<void> {
  await c.query('delete from public.drive_database where drive_code <> all($1::text[])', [
    START_DRIVES,
  ]);
  const found = await c.query<{ name: string }>(
    "select datname as name from pg_database where starts_with(datname, 'prb_drive_') and datname <> all($1::text[])",
    [START_DRIVES.map((code) => `prb_drive_${code}`)],
  );
  if (found.rows.length === 0) return;
  const db = openDatabase<unknown>(parseConnectionUrl(setting('PRB_E2E_ADMIN_URL')), 1);
  try {
    for (const { name } of found.rows) {
      await sql`drop database ${sql.id(name)} with (force)`.execute(db);
    }
  } finally {
    await db.destroy();
  }
}

// The key of 1 staff session in Redis (R1-07): staff:sess:<h>.
const SESSION_KEY = /(^|:)staff:sess:[0-9a-f]+$/;

async function insertStatistics(
  trx: Transaction<unknown>,
  drive: string,
  rows: readonly StatisticRow[],
  run: StatisticRun | null,
): Promise<void> {
  for (const one of rows) {
    await sql`insert into public.drive_statistic
        (drive_code, stage, state, category, gender, district, post, application_count)
      values (${drive}, ${one.stage}, ${one.state}, ${one.category}, ${one.gender},
        ${one.district}, ${one.post}, ${one.count})`.execute(trx);
  }
  if (run === null) return;
  await sql`insert into public.drive_statistic_run
      (drive_code, calculated_at, application_count, group_count)
    values (${drive}, ${run.calculatedAt}::timestamptz, ${run.applications}, ${run.groups})
    on conflict (drive_code) do update
      set calculated_at = excluded.calculated_at, application_count = excluded.application_count,
        group_count = excluded.group_count`.execute(trx);
}

export function createWorld(connections: Connections): World {
  const { appDb, redis } = connections;
  const seeded = new Map<SeedName, Seeded>();
  let watermark = { event: '0', change: '0' };
  let marks = { api: 0, console: 0 };

  // The account with the store functions of @prb/staff in withAudit (a system context
  // 'test.seed'), at the time of the clock of M.
  const seedAccount = async (name: SeedName, input: AccountSeed): Promise<Seeded> => {
    const hasher = await connections.hasher();
    const at = new Date(await control.now());
    const password = testPassword('staff');
    const passwordHash = await hasher.hash(password);
    const totpSecret = input.enrolled ? newTotpSecret() : null;
    const totpKey = Buffer.from(setting('PRB_E2E_TOTP_KEY'), 'base64');
    const id = randomUUID();
    await withAudit(appDb, { ...SEED_CONTEXT, objectId: id }, async (trx) => {
      const firstPasswordExpiresAt = new Date(at.getTime() + FIRST_PASSWORD_TTL_MS);
      const made = await insertStaffAccount(trx, {
        id,
        email: input.email,
        name: input.name,
        role: input.role,
        passwordHash,
        firstPasswordExpiresAt,
        now: at,
      });
      await updateStaffPassword(trx, {
        id,
        passwordHash,
        expectedHash: made.passwordHash,
        ...(input.mustChange
          ? { mustChange: true, firstPasswordExpiresAt }
          : { mustChange: false }),
        now: at,
      });
      if (totpSecret !== null) {
        const totpSecretEnc = encryptTotpSecret(totpKey, totpSecret, id);
        await setTotpSecret(trx, { id, totpSecretEnc, now: at });
        await enableTotp(trx, { id, expectedSecretEnc: totpSecretEnc, now: at });
      }
      for (const grant of input.grants) {
        await insertGrant(trx, {
          id: randomUUID(),
          accountId: id,
          code: grant.code,
          driveCode: grant.driveCode,
          boardCode: grant.boardCode ?? null,
          venueCode: null,
          now: at,
        });
      }
    });
    const made: Seeded = {
      id,
      email: input.email,
      name: input.name,
      role: input.role,
      password,
      totpSecret,
    };
    seeded.set(name, made);
    return made;
  };

  const world: World = {
    async reset() {
      await control.reset();
      seeded.clear();
      // No row goes through a trigger (a test reset, not a change of the portal).
      await asAdmin(async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query('delete from public.drive_config_alert');
        await clearDrafts(c);
        await c.query('delete from public.drive_official_pdf');
        await c.query('delete from public.staff_recovery_code');
        await c.query('delete from public.staff_permission_grant');
        await c.query('delete from public.staff_account');
        await c.query('delete from public.drive_statistic');
        await c.query('delete from public.drive_statistic_run');
        // R1-29: the publish and re-check rows, and the versions above the versions of the start.
        await c.query('delete from public.drive_config_recheck_mark');
        await c.query('delete from public.drive_config_recheck_item');
        await c.query('delete from public.drive_config_recheck');
        await c.query('delete from public.drive_config_publish');
        const above = ['kp_cons_2024', BASE_HIGHEST];
        await c.query(
          'delete from public.drive_config_test_set where version > (case when drive_code = $1 then $2::int else 1 end)',
          above,
        );
        await c.query(
          'delete from public.drive_config_version where version > (case when drive_code = $1 then $2::int else 1 end)',
          above,
        );
        // R1-108: also version 1 of a drive that a test made.
        await c.query(
          'delete from public.drive_config_test_set where drive_code <> all($1::text[])',
          [CONFIG_DRIVES],
        );
        await c.query(
          'delete from public.drive_config_version where drive_code <> all($1::text[])',
          [CONFIG_DRIVES],
        );
        await dropNewDrives(c);
        await c.query(
          "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
          [CONFIG_DRIVES],
        );
        await c.query('grant select on public.drive_statistic to prb_app');
        await grantPublishUpdate(c);
        await c.query(
          "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
          [READY_DRIVES],
        );
        for (const [code, state] of UNREADY_DRIVES) {
          await c.query('update public.drive_database set state = $2 where drive_code = $1', [
            code,
            state,
          ]);
        }
        await c.query(
          "update public.drive_database set state = 'failed' where drive_code = any($1::text[])",
          [OTHER_DRIVES],
        );
        const result = await c.query<{ event: string; change: string }>(
          'select (select coalesce(max(id), 0) from audit_event)::text as event, (select coalesce(max(id), 0) from audit_change)::text as change',
        );
        const row = result.rows[0];
        if (row === undefined) throw new Error('no watermark');
        watermark = row;
      });
      await redis.flushall();
      marks = {
        api: await sizeOf(setting('PRB_E2E_API_LOG')),
        console: await sizeOf(setting('PRB_E2E_CONSOLE_LOG')),
      };
    },
    seed: (name) => seedAccount(name, SEEDS[name]),
    seeded(name) {
      const made = seeded.get(name);
      if (made === undefined) throw new Error(`${name} is not seeded in this test`);
      return made;
    },
    async code(name) {
      const secret = world.seeded(name).totpSecret;
      if (secret === null) throw new Error(`${name} has no 2FA`);
      return totpCode(secret, totpStepOf(await control.now()));
    },
    stepOne(requester, name, password) {
      const account = world.seeded(name);
      return requester.request.post(SESSION, {
        headers: { origin: ORIGIN },
        data: { email: account.email, password: password ?? account.password },
      });
    },
    async logIn(requester, name) {
      const first = await world.stepOne(requester, name);
      if (first.status() !== 200) throw new Error(`log in: step 1 gives ${String(first.status())}`);
      const second = await requester.request.post(SECOND_FACTOR, {
        headers: { origin: ORIGIN },
        data: { code: await world.code(name) },
      });
      if (second.status() !== 204) {
        throw new Error(`log in: the second factor gives ${String(second.status())}`);
      }
    },
    async seedST() {
      await world.setStatistics('kpsi26', ST_KPSI26, {
        calculatedAt: '2026-12-08T09:59:30.000Z',
        applications: 165,
        groups: 4,
      });
      await world.setStatistics('wbpc26', ST_WBPC26, {
        calculatedAt: '2026-12-08T09:59:40.000Z',
        applications: 1234567,
        groups: 1,
      });
    },
    setStatistics: (drive, rows, run) =>
      withAudit(appDb, { ...JOB_CONTEXT, objectId: drive }, (trx) =>
        insertStatistics(trx, drive, rows, run),
      ),
    auditEvents: (action) =>
      asAdmin(async (c) => {
        const result =
          action === undefined
            ? await c.query<Row>('select * from audit_event where id > $1::bigint order by id', [
                watermark.event,
              ])
            : await c.query<Row>(
                'select * from audit_event where id > $1::bigint and action = $2 order by id',
                [watermark.event, action],
              );
        return result.rows;
      }),
    auditCounts: () =>
      asAdmin(async (c) => {
        const result = await c.query<{ event: number; change: number }>(
          'select (select count(*) from audit_event where id > $1::bigint)::int as event, (select count(*) from audit_change where id > $2::bigint)::int as change',
          [watermark.event, watermark.change],
        );
        const row = result.rows[0];
        if (row === undefined) throw new Error('no counts');
        return row;
      }),
    revokeStatisticsRead: () =>
      asAdmin(async (c) => {
        await c.query('revoke select on public.drive_statistic from prb_app');
      }),
    grantStatisticsRead: () =>
      asAdmin(async (c) => {
        await c.query('grant select on public.drive_statistic to prb_app');
      }),
    async mLog() {
      const lines = await linesAfter(setting('PRB_E2E_API_LOG'), marks.api);
      return lines.map((line) => JSON.parse(line) as Row);
    },
    consoleLog: () => linesAfter(setting('PRB_E2E_CONSOLE_LOG'), marks.console),
    async mRequests() {
      const lines = await world.mLog();
      return lines.flatMap((line) => {
        const req = line.req as { method?: string; path?: string } | undefined;
        const res = line.res as { statusCode?: number } | undefined;
        if (req?.method === undefined || req.path === undefined) return [];
        return [{ method: req.method, path: req.path, status: res?.statusCode }];
      });
    },
    async redisKeys(pattern = '*') {
      return (await redis.keys(pattern)).sort();
    },
    central: (fn) => asAdmin(fn),
    async drivesWorld() {
      await asAdmin(async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query(
          "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
          [CONFIG_DRIVES],
        );
      });
      for (const name of DRIVE_SEED_NAMES)
        await seedAccount(name, DRIVE_SEEDS[name] ?? SEEDS[name]);
      for (const code of ['kp_si_2023', 'kp_cons_2024', 'wbp_cons_2024']) {
        await world.drivePrepare(code, 1, 'SA1');
        await world.driveApprove(code, 1, 'SA2');
        await world.drivePublish(code, 1, 'SA1');
      }
    },
    drivePrepare: (code, version, by) => control.drivePrepare(code, version, actorOf(by)),
    driveApprove: (code, version, by) => control.driveApprove(code, version, actorOf(by)),
    drivePublish: (code, version, by) => control.drivePublish(code, version, actorOf(by)),
    recordEdited: (code, version, edit) => control.recordEdited(code, version, edit),
    publishRow: (code, version) =>
      asAdmin(async (c) => {
        const result = await c.query<Row>(
          'select * from public.drive_config_publish where drive_code = $1 and version = $2',
          [code, version],
        );
        return result.rows[0];
      }),
    auditCount: (action) =>
      asAdmin(async (c) => {
        const result = await c.query<{ count: number }>(
          'select count(*)::int as count from audit_event where id > $1::bigint and action = $2',
          [watermark.event, action],
        );
        return result.rows[0]?.count ?? 0;
      }),
    async endSessions(email) {
      const id = await asAdmin(async (c) => {
        const result = await c.query<{ id: string }>(
          'select id::text as id from public.staff_account where email = $1',
          [email],
        );
        return result.rows[0]?.id;
      });
      if (id === undefined) throw new Error(`no account ${email}`);
      let ended = 0;
      for (const key of await redis.keys('*staff:sess:*')) {
        if (!SESSION_KEY.test(key)) continue;
        if ((await redis.hget(key, 'accountId')) !== id) continue;
        ended += await redis.del(key);
      }
      return ended;
    },
    breakApprove: (on) =>
      asAdmin(async (c) => {
        if (on) await c.query('revoke update on public.drive_config_publish from prb_app');
        else await grantPublishUpdate(c);
      }),
  };
  // The actor of a store step: a seeded account of the running test.
  const actorOf = (name: SeedName): StepActor => {
    const account = world.seeded(name);
    return { id: account.id, role: account.role };
  };
  return world;
}
