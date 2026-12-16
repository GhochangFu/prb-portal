// The world W25 of the helpdesk tests of the admin group (R1-25): the files world of R1-15 (the
// candidate group, the store S and FILES_S3_* in process.env), the drives kpsi26 and wbpc26 (state
// ready, real drive databases; kpsi26 has the document madhyamik_admit) and the registry row wbps26
// (state creating), and the admin app M with the staff accounts of the test-case file (P16) and the
// clock at T0. The admin app has the key ring of the candidate world (the key k1). HW (the accounts
// H1 to H6 and their summary rows) is a seed of the test. Before each test: no staff row and no
// summary row (as the superuser with no trigger, a test reset). The rows of the seed (accounts,
// staff) are audited as 'test.seed'; the audit helpers of the world count only the rows of the
// test, so a test takes its counts after the seed.
// The profiles of HW (the Aadhaar of H1 with k1, of H3 with k9) and the files of H1 and H2 are the
// part of HW that the detail and the link routes read; the tasks of those routes add them here.
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import {
  activeGrantsOf,
  createStaffPasswordHasher,
  loadArgon2Params,
  revokeGrant,
  type StaffPasswordHasher,
} from '@prb/staff';
import { adminTestEnv, testPassword } from '@prb/testing';
import { driveDb, withAdmin } from '@prb/test-world';
import type { Kysely } from 'kysely';
import request from 'supertest';
import { afterAll, afterEach, beforeEach } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import type { Row } from './account-world.js';
import { seedSummary } from './applications-world.js';
import { testDrive } from './draft-world.js';
import { useFilesWorld } from './files-world.js';
import { LogCapture } from './helpers.js';
import type { ProfileWorld } from './profile-world.js';
import { stepOf } from './staff-totp.js';
import {
  CONSOLE_ORIGIN,
  IPA,
  SEEDS,
  UA,
  loginStaff,
  seedStaffAccount,
  type ApiApp as StaffApiApp,
  type Seeded,
  type Server,
  type StaffAccountSeed,
} from './staff-world.js';

export type { StaffApiApp, Seeded };
export { CONSOLE_ORIGIN, IPA, UA };

const CENTRAL = 'prb_central';
const ACCOUNT_T0 = Date.parse('2026-12-08T10:00:00.000Z');

// T0 of the test-case file (15:30 IST).
export const T0 = Date.parse('2026-12-16T10:00:00.000Z');
export const SEARCH = '/admin/v1/helpdesk/search';
export const HELPDESK_DRIVES = ['kpsi26', 'wbpc26'] as const;
// The password of each candidate of the world (new for each test process).
export const CANDIDATE_PASSWORD = testPassword('candidate');

// The ISO text of T0 − seconds.
export function before(seconds: number): string {
  return new Date(T0 - seconds * 1000).toISOString();
}

export type HName = 'H1' | 'H2' | 'H3' | 'H4' | 'H5' | 'H6';

export interface HAccount {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

// The accounts of HW, in the order of the seed (the registration numbers WBPRB26R0000001 to
// WBPRB26R0000006).
export const HW: Record<HName, HAccount> = {
  H1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876543210',
    email: 'ananya.mondal@example.com',
  },
  H2: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-15',
    mobile: '9830000002',
    email: 's.rahman@example.com',
  },
  H3: {
    name: 'রহিম শেখ'.normalize('NFC'),
    dateOfBirth: '1998-05-02',
    mobile: '9876500013',
    email: 'rahim.bn@example.com',
  },
  H4: {
    name: 'RAHIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500014',
    email: 'rahim.sheikh@example.com',
  },
  H5: {
    name: 'KARIM SHEIKH',
    dateOfBirth: '1998-05-02',
    mobile: '9876500015',
    email: 'karim@example.com',
  },
  H6: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-15',
    mobile: '9876500016',
    email: 'ananya.m2@example.com',
  },
};

export type HelpdeskStaff = 'SA1' | 'PA1' | 'PA2' | 'PU1' | 'PU4' | 'PU6' | 'PU7' | 'VO1';

// The staff accounts of the test-case file (P16). PU7: its only grant is revoked after the seed.
const STAFF_SEEDS: Record<HelpdeskStaff, Omit<StaffAccountSeed, 'password'>> = {
  SA1: SEEDS.SA1,
  PA1: { ...SEEDS.PA1, name: 'ANITA ROY' },
  PA2: {
    email: 'pa2@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    enrolled: true,
    grants: [],
    mustChange: true,
  },
  PU1: { ...SEEDS.PU1, name: 'BIKASH SAHA' },
  PU4: {
    email: 'pu4@prb.example.test',
    name: 'MOUMITA SEN',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'duplicate.check', driveCode: null }],
  },
  PU6: {
    email: 'pu6@prb.example.test',
    name: 'SUMAN BERA',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'helpdesk.search', driveCode: 'wbpc26' }],
  },
  PU7: {
    email: 'pu7@prb.example.test',
    name: 'TAPAN KAR',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'helpdesk.search', driveCode: 'kpsi26' }],
  },
  VO1: SEEDS.VO1,
};

// The account IDs of HW.
export type HIds = Record<HName, string>;

export interface SendOptions {
  cookie?: string;
  body?: unknown;
  // A raw body text with the type application/json (a body that is not JSON, a key 2 times).
  raw?: string;
  query?: string; // the text after the path, with its '?'
  origin?: string | null; // default CONSOLE_ORIGIN; null sends no Origin
  headers?: Record<string, string>;
}

export interface HelpdeskWorld extends ProfileWorld {
  // HW: the accounts H1 to H6 (in this order) and their summary rows.
  hw(): Promise<HIds>;
  // 1 more account (for example H7 of TC-R1-25-26).
  candidate(input: HAccount): Promise<string>;
  staff(name: HelpdeskStaff): Promise<Seeded>;
  admin(): Promise<StaffApiApp>; // M with the settings of the world and the clock T0
  signedIn(name: HelpdeskStaff): Promise<{ m: StaffApiApp; seeded: Seeded; cookie: string }>;
  // The audit counts of prb_central and of the 2 drive databases (rows of this test only for
  // prb_central; all rows for a drive database).
  counts(): Promise<Record<string, number>>;
  helpdeskEvents(): Promise<Row[]>; // the audit_event rows helpdesk.* of the test, ordered by id
}

function ignore(): void {
  // The error of a close of an app that did not start.
}

function sender(server: Server): StaffApiApp['send'] {
  return (method, path, options = {}) => {
    let call = request(server)
      [method](path)
      .set('X-Forwarded-For', options.ip ?? IPA)
      .set('User-Agent', UA);
    if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
    const origin = options.origin === undefined ? CONSOLE_ORIGIN : options.origin;
    if (origin !== null) call = call.set('Origin', origin);
    for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
    return options.body === undefined ? call : call.send(options.body as object);
  };
}

// S(X, body): POST SEARCH with the JSON body (or the raw text), the Origin of the console.
export function S(
  m: StaffApiApp,
  cookie: string | undefined,
  body: unknown,
  options: Omit<SendOptions, 'cookie' | 'body'> = {},
): Promise<request.Response> {
  let call = request(m.server)
    .post(`${SEARCH}${options.query ?? ''}`)
    .set('X-Forwarded-For', IPA)
    .set('User-Agent', UA);
  const origin = options.origin === undefined ? CONSOLE_ORIGIN : options.origin;
  if (origin !== null) call = call.set('Origin', origin);
  if (cookie !== undefined) call = call.set('Cookie', cookie);
  for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
  if (options.raw !== undefined) {
    return call.set('Content-Type', 'application/json').send(options.raw);
  }
  return body === undefined ? call : call.send(body as object);
}

// The summary rows of HW (with the deleted row of kpsi26).
function summaryOf(ids: HIds) {
  return [
    {
      driveCode: 'kpsi26',
      applicationId: 1,
      candidateId: ids.H1,
      applicationNo: 'KS26000001',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(86400),
    },
    {
      driveCode: 'wbpc26',
      applicationId: -1,
      candidateId: ids.H1,
      applicationNo: null,
      state: 'draft',
      paymentState: null,
      changedAt: before(7200),
    },
    {
      driveCode: 'wbpc26',
      applicationId: 7,
      candidateId: ids.H2,
      applicationNo: 'WC26000007',
      state: 'submitted',
      paymentState: 'pending',
      changedAt: before(3600),
    },
    {
      driveCode: 'kpsi26',
      applicationId: 2,
      candidateId: ids.H3,
      applicationNo: 'KS26000002',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(1800),
    },
    {
      driveCode: 'kpsi26',
      applicationId: 3,
      candidateId: ids.H6,
      applicationNo: 'KS26000003',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(600),
    },
    {
      driveCode: 'kpsi26',
      applicationId: 9,
      candidateId: null,
      applicationNo: 'KS26000009',
      state: 'submitted',
      paymentState: 'not_required',
      changedAt: before(600),
      deleted: true,
    },
  ];
}

// The document of the drive file of kpsi26 (the test-case file).
function kpsi26Edit(config: Record<string, unknown>): void {
  (config.rules as Record<string, unknown>).documents = [
    { id: 'madhyamik_admit', label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' } },
  ];
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useHelpdeskWorld(): () => HelpdeskWorld {
  const files = useFilesWorld();
  let staffDb: Kysely<unknown> | undefined;
  let hasher: StaffPasswordHasher | undefined;
  const closers: (() => Promise<unknown>)[] = [];
  let world: HelpdeskWorld | undefined;

  beforeEach(async () => {
    const base = files();
    staffDb ??= openDatabase<unknown>(parseConnectionUrl(base.pg.appUrl), 2);
    hasher ??= await createStaffPasswordHasher(loadArgon2Params({}));
    const db = staffDb;
    const staffHasher = hasher;
    // No trigger runs: a test reset, not a change of the portal. The configuration rows of the 2
    // drives go before testDrive puts version 1 in again.
    await base.pg.guardOff(CENTRAL, async (c) => {
      await c.query('delete from public.candidate_summary');
      await c.query('delete from public.staff_recovery_code');
      await c.query('delete from public.staff_permission_grant');
      await c.query('delete from public.staff_account');
      const codes = [...HELPDESK_DRIVES];
      await c.query(
        'delete from public.drive_config_recheck_item where recheck_id in (select id from public.drive_config_recheck where drive_code = any($1::text[]))',
        [codes],
      );
      await c.query('delete from public.drive_config_recheck where drive_code = any($1::text[])', [
        codes,
      ]);
      await c.query('delete from public.drive_config_publish where drive_code = any($1::text[])', [
        codes,
      ]);
      await c.query('delete from public.drive_config_test_set where drive_code = any($1::text[])', [
        codes,
      ]);
      await c.query('delete from public.drive_config_version where drive_code = any($1::text[])', [
        codes,
      ]);
    });
    await testDrive(base, 'kpsi26', kpsi26Edit);
    await testDrive(base, 'wbpc26');
    await base.pg.guardOff(CENTRAL, async (c) => {
      await c.query(
        "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
        [[...HELPDESK_DRIVES]],
      );
      await c.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('wbps26', $1, $2, 'prb_drive_wbps26', 'creating') on conflict (drive_code) do update set state = 'creating'",
        [base.pg.host, base.pg.port],
      );
    });
    // The clock of the world is T0 of R1-25.
    base.at((T0 - ACCOUNT_T0) / 1000);
    const staffEnv: Record<string, string> = {
      ...adminTestEnv(),
      // The key ring of the candidate world: M decrypts what C encrypted (the key k1).
      AADHAAR_ENC_KEYS: base.env.AADHAAR_ENC_KEYS ?? '',
      AADHAAR_ENC_ACTIVE_KEY_ID: base.env.AADHAAR_ENC_ACTIVE_KEY_ID ?? '',
    };

    const candidate = async (input: HAccount): Promise<string> => {
      const account = await base.seedAccount({ ...input, password: CANDIDATE_PASSWORD });
      return account.id;
    };

    const extensions: Omit<HelpdeskWorld, keyof ProfileWorld> = {
      async hw() {
        const ids = {} as HIds;
        for (const name of Object.keys(HW) as HName[]) ids[name] = await candidate(HW[name]);
        await seedSummary(base, summaryOf(ids));
        return ids;
      },
      candidate,
      async staff(name) {
        const seeded = await seedStaffAccount(
          {
            db,
            hasher: staffHasher,
            totpKey: Buffer.from(staffEnv.STAFF_TOTP_KEY ?? '', 'base64'),
            now: base.now(),
          },
          { ...STAFF_SEEDS[name], password: testPassword('staff') },
        );
        if (name === 'PU7') {
          const id = seeded.account.id;
          await withAudit(
            db,
            {
              actorId: null,
              actorRole: 'system',
              action: 'test.seed',
              objectType: 'staff_account',
              objectId: id,
              ip: null,
            },
            async (trx) => {
              for (const grant of await activeGrantsOf(trx, id)) {
                await revokeGrant(trx, { id: grant.id, accountId: id, now: base.now() });
              }
            },
          );
        }
        return seeded;
      },
      async admin() {
        const config = loadApiConfig({
          ...base.env,
          NODE_ENV: 'test',
          API_GROUP: 'admin',
          PORT: '3000',
          CENTRAL_DATABASE_URL: base.pg.appUrl,
          REDIS_URL: base.redisUrl,
          LOG_LEVEL: 'info',
          TRUST_PROXY_HOPS: '1',
          ...staffEnv,
        });
        const logs = new LogCapture();
        const made = await createApp(config, { logStream: logs, staff: { now: () => base.now() } });
        try {
          await made.init();
        } catch (error) {
          await made.close().catch(ignore);
          throw error;
        }
        closers.unshift(() => made.close());
        const server = made.getHttpServer() as Server;
        return {
          app: made,
          server,
          logs,
          send: sender(server),
          runtime: () => made.get<StaffRuntime>(STAFF_RUNTIME, { strict: false }),
        };
      },
      async signedIn(name) {
        const seeded = await self.staff(name);
        const m = await self.admin();
        const cookie = await loginStaff(m, seeded, stepOf(base.now().getTime()));
        return { m, seeded, cookie };
      },
      async counts() {
        const central = await base.auditCounts();
        const result: Record<string, number> = {
          'prb_central.audit_event': central.event,
          'prb_central.audit_change': central.change,
        };
        for (const code of HELPDESK_DRIVES) {
          const row = await withAdmin(base.pg, driveDb(code), async (c) => {
            const counted = await c.query<{ event: number; change: number }>(
              'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change',
            );
            return counted.rows[0];
          });
          result[`${code}.audit_event`] = row?.event ?? -1;
          result[`${code}.audit_change`] = row?.change ?? -1;
        }
        return result;
      },
      async helpdeskEvents() {
        const rows = await base.auditEvents();
        return rows.filter(
          (row) => typeof row.action === 'string' && row.action.startsWith('helpdesk.'),
        );
      },
    };
    const self: HelpdeskWorld = Object.assign(base, extensions);
    world = self;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  afterAll(async () => {
    await staffDb?.destroy();
  });

  return () => {
    if (world === undefined) throw new Error('the helpdesk world runs only in a test');
    return world;
  };
}
