// The world of the contact change tests of the admin group (R1-105): the drive list world of R1-13
// (PostgreSQL in state A, Redis with FLUSHALL, the worker W with the fake senders), the drive
// kpsi26, the admin group M and the staff accounts SA1, PA1, PA2, PU1 and VO1 in the same
// PostgreSQL. The clock of M, C and W starts at T0 of the test-case file. The jobs of M go to the
// queue of the world, so that W and jobPayloads() of the account world see them. Before each test
// there is no staff row, no summary row, no link and no request.
import { randomUUID } from 'node:crypto';
import type { CandidateAccount } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { insertEntries, insertLink, decideEntry, pairOf, unlinkEntry } from '@prb/duplicates';
import {
  createNotifier,
  loadOtpConfig,
  openNotificationQueue,
  type JobPayload,
  type Notifier,
} from '@prb/notify';
import { createStaffPasswordHasher, loadArgon2Params, type StaffPasswordHasher } from '@prb/staff';
import type { TelemetryMemory } from '@prb/telemetry';
import { adminTestEnv, testPassword } from '@prb/testing';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import type request from 'supertest';
import { afterAll, afterEach, beforeEach } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import type { AccountInput, Row } from './account-world.js';
import { seedVersion, setClock, useDriveListWorld } from './drive-list-world.js';
import { sender } from './duplicate-world.js';
import { LogCapture } from './helpers.js';
import type { ProfileWorld } from './profile-world.js';
import { stepOf } from './staff-totp.js';
import {
  SEEDS,
  STAFF,
  STAFF_COOKIE,
  loginStaff,
  seedStaffAccount,
  type ApiApp as StaffApiApp,
  type Seeded,
  type Server,
  type StaffAccountSeed,
} from './staff-world.js';

export type { StaffApiApp, Seeded };

const CENTRAL = 'prb_central';
// The wait of a request for both values, in seconds.
export const DAY_SECONDS = 86400;

// T0 of the test-case file: 12:00 IST of 28 December 2026.
export const T0 = Date.parse('2026-12-28T06:30:00.000Z');
export const CONTACT_REQUESTS = '/admin/v1/contact-requests';
export const FIND = `${CONTACT_REQUESTS}/find`;
export const CANDIDATE_PAGE = `${CONTACT_REQUESTS}/candidates`;
export const KPSI = 'kpsi26';
// The new values, the proof reference and the reason of the test-case file.
export const N1 = '9876511111';
export const E1 = 'new.a1@example.test';
export const PROOF_KIND = 'madhyamik_admit';
export const PROOF = 'WB-REF-77812';
export const REASON = 'Phone lost, ticket 4411';
export const DISABLE_REASON = 'Misuse, order 77';
// The password of each candidate of the world (new for each test process).
export const CANDIDATE_PASSWORD = testPassword('candidate');

// A free new mobile number for the candidate i of a test.
export const newMobile = (i: number): string => String(9876530001 + i);

// T0 + seconds as an ISO text.
export const iso = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();

export type ContactCandidate = 'A1' | 'A2' | 'A3' | 'A4';

// The candidates of the test-case file. A4 is a legacy account with an empty e-mail address.
export const CANDIDATES: Record<ContactCandidate, Omit<AccountInput, 'password'>> = {
  A1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500001',
    email: 'a1@example.test',
  },
  A2: {
    name: 'SK. RAHAMAN',
    dateOfBirth: '1999-01-15',
    mobile: '9876500002',
    email: 'a2@example.test',
  },
  A3: {
    name: 'রহিম শেখ'.normalize('NFC'),
    dateOfBirth: '1998-05-02',
    mobile: '9876500003',
    email: 'a3@example.test',
  },
  A4: { name: 'TAPAS GHOSH', dateOfBirth: '1997-03-09', mobile: '9876500004', email: '' },
};

export type ContactStaff = 'SA1' | 'SA2' | 'PA1' | 'PA2' | 'PU1' | 'PU8' | 'VO1';

const STAFF_SEEDS: Record<ContactStaff, Omit<StaffAccountSeed, 'password'>> = {
  SA1: SEEDS.SA1,
  SA2: SEEDS.SA2,
  PA1: SEEDS.PA1,
  PA2: {
    email: 'pa2@prb.example.test',
    name: 'MOUSUMI SEN',
    role: 'prb_admin',
    enrolled: true,
    grants: [],
  },
  PU1: SEEDS.PU1,
  // R1-114: a PRB user whose only grant is message.search, with no drive.
  PU8: {
    email: 'pu8@prb.example.test',
    name: 'KAKALI DUTTA',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'message.search', driveCode: null }],
  },
  VO1: SEEDS.VO1,
};

export interface Signed {
  seeded: Seeded;
  cookie: string;
}

export interface ContactAdminWorld extends ProfileWorld {
  // The account of the name. A1 first gets WBPRB26R0000001.
  candidate(name: ContactCandidate): Promise<CandidateAccount>;
  // n accounts with the mobile numbers from 9876520001 (the names do not matter).
  candidates(n: number): Promise<CandidateAccount[]>;
  staff(name: ContactStaff, change?: { mustChange?: boolean }): Promise<Seeded>;
  // M. notifier: wraps the notifier of the queue of the world (a test refuses a job).
  admin(options?: { notifier?: (inner: Notifier) => Notifier }): Promise<StaffApiApp>;
  // The staff account, logged in on m with the 2 steps (a recent second factor).
  signedIn(m: StaffApiApp, name: ContactStaff, change?: { mustChange?: boolean }): Promise<Signed>;
  // 1 more login of the account at the time of the clock.
  again(m: StaffApiApp, seeded: Seeded): Promise<string>;
  // A session of the session store with no login (VO1: its role has no login in M).
  sessionOf(m: StaffApiApp, seeded: Seeded): Promise<string>;
  // The link of the 2 accounts (link), an open entry with no link (open), or a removed link.
  pair(a: string, b: string, by: Seeded, state: 'link' | 'open' | 'unlinked'): Promise<void>;
  requests(): Promise<Row[]>; // contact_request (all columns), order by requested_at, id
  accountRow(id: string): Promise<Row | undefined>; // candidate_account (all columns)
  // 1 open request of the staff member for each candidate at the time of the clock, written with the
  // state function (a seed: no route, no audit event and no job).
  seedRequests(staffId: string, accountIds: readonly string[]): Promise<string[]>;
  clearRequests(): Promise<void>; // removes each request (no trigger), for the next run of a test
}

function ignore(): void {
  // The error of a close of an app that did not start, or of a closed Redis connection.
}

// T0 + seconds on the clocks of M, C and W.
export function atSeconds(w: ProfileWorld, seconds: number): void {
  setClock(w, iso(seconds));
}

// The create body of RM, RE and RB of the test-case file, with the changes of the test.
export function createBody(
  candidateId: string,
  lost: 'mobile' | 'email' | 'both',
  change: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    candidateId,
    lost,
    ...(lost === 'email' ? {} : { newMobile: N1 }),
    ...(lost === 'mobile' ? {} : { newEmail: E1 }),
    proofKind: PROOF_KIND,
    proofReference: PROOF,
    reason: REASON,
    ...change,
  };
}

// POST CONTACT_REQUESTS with the body.
export function create(
  m: StaffApiApp,
  cookie: string | undefined,
  body: Record<string, unknown>,
  options: { origin?: string | null } = {},
): Promise<request.Response> {
  return m.send('post', CONTACT_REQUESTS, {
    ...options,
    body,
    ...(cookie === undefined ? {} : { cookie }),
  });
}

// The disable or the enable of a staff account (R1-115).
export function setStaffStatus(
  m: StaffApiApp,
  cookie: string | undefined,
  staffId: string,
  to: 'disable' | 'enable',
  body: Record<string, unknown> = { reason: DISABLE_REASON },
): Promise<request.Response> {
  return m.send('post', `${STAFF}/${staffId}/${to}`, {
    body,
    ...(cookie === undefined ? {} : { cookie }),
  });
}

// The status and the error code of an answer.
export function codeOf(res: request.Response): [number, unknown] {
  return [res.status, (res.body as { error?: unknown }).error];
}

// "Nothing changes" of the test-case file: no request row, no new audit row and no job.
export async function stateOf(w: ContactAdminWorld): Promise<{
  requests: Row[];
  audit: { event: number; change: number };
  jobs: JobPayload[];
}> {
  return {
    requests: await w.requests(),
    audit: await w.auditCounts(),
    jobs: await w.jobPayloads(),
  };
}

// A drive with a published version 1 that closes at the time.
export function closingDrive(w: ProfileWorld, code: string, closesAt: string): Promise<void> {
  return seedVersion(w, {
    code,
    version: 1,
    edit: (config) => {
      config.opensAt = '2026-12-01T10:00:00+05:30';
      config.closesAt = closesAt;
      delete config.editWindow;
    },
  });
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
// telemetry: M and C write their spans and metrics to this memory (see useAccountWorld).
export function useContactAdminWorld(
  worldOptions: { telemetry?: { memory: TelemetryMemory } } = {},
): () => ContactAdminWorld {
  let pool: Kysely<unknown> | undefined;
  let hasher: StaffPasswordHasher | undefined;
  const closers: (() => Promise<unknown>)[] = [];
  let world: ContactAdminWorld | undefined;

  const drives = useDriveListWorld({
    ...(worldOptions.telemetry === undefined ? {} : { telemetry: worldOptions.telemetry }),
    async beforeTest(pg) {
      pool ??= openDatabase<unknown>(parseConnectionUrl(pg.appUrl), 4);
      hasher ??= await createStaffPasswordHasher(loadArgon2Params({}));
      // No trigger runs: a test reset, not a change of the portal.
      await pg.guardOff(CENTRAL, async (c) => {
        await c.query('delete from public.candidate_summary');
        await c.query('delete from public.hold_check_work');
        await c.query('delete from public.candidate_link');
        await c.query('delete from public.duplicate_entry');
        await c.query('delete from public.duplicate_check_work');
        await c.query('delete from public.contact_request');
        await c.query('delete from public.staff_recovery_code');
        await c.query('delete from public.staff_permission_grant');
        await c.query('delete from public.staff_account');
        await c.query('delete from public.drive_config_publish where drive_code = $1', [KPSI]);
        await c.query('delete from public.drive_config_test_set where drive_code = $1', [KPSI]);
        await c.query('delete from public.drive_config_version where drive_code = $1', [KPSI]);
      });
    },
  });

  beforeEach(async () => {
    const base = drives();
    if (pool === undefined || hasher === undefined) throw new Error('the world did not start');
    const db = pool;
    const staffHasher = hasher;
    atSeconds(base, 0);
    await seedVersion(base, { code: KPSI, version: 1 });
    // The jobs of M have the job key of the world: W and jobPayloads() read them.
    const staffEnv: Record<string, string> = {
      ...adminTestEnv(),
      NOTIFY_JOB_KEY: base.env.NOTIFY_JOB_KEY ?? '',
    };
    const connection = new Redis(base.redisUrl, { maxRetriesPerRequest: null });
    connection.on('error', ignore);
    const queue = openNotificationQueue({ connection, prefix: base.queuePrefix });
    closers.push(
      () => queue.close(),
      () => connection.quit(),
    );
    const otp = loadOtpConfig({ ...base.env, NODE_ENV: 'test' });
    const worldNotifier = createNotifier({
      queue,
      jobKey: otp.notifyJobKey,
      attempts: otp.attempts,
      backoffMs: otp.backoffMs,
      now: () => base.now(),
    });
    const seedContext = (objectType: string, objectId: string) => ({
      actorId: null,
      actorRole: 'system' as const,
      action: 'test.seed',
      objectType,
      objectId,
      ip: null,
    });

    const extensions: Omit<ContactAdminWorld, keyof ProfileWorld> = {
      candidate: (name) => base.seedAccount({ ...CANDIDATES[name], password: CANDIDATE_PASSWORD }),
      async candidates(n) {
        const made: CandidateAccount[] = [];
        for (let i = 1; i <= n; i += 1) {
          const mobile = String(9876520000 + i);
          made.push(
            await base.seedAccount({
              name: 'RIYA GHOSH',
              dateOfBirth: '2001-02-03',
              mobile,
              email: `c${mobile}@example.test`,
              password: CANDIDATE_PASSWORD,
            }),
          );
        }
        return made;
      },
      staff: (name, change = {}) =>
        seedStaffAccount(
          {
            db,
            hasher: staffHasher,
            totpKey: Buffer.from(staffEnv.STAFF_TOTP_KEY ?? '', 'base64'),
            now: base.now(),
          },
          { ...STAFF_SEEDS[name], password: testPassword('staff'), ...change },
        ),
      async admin(options = {}) {
        const config = loadApiConfig({
          ...base.env,
          NODE_ENV: 'test',
          API_GROUP: 'admin',
          PORT: '3000',
          CENTRAL_DATABASE_URL: base.pg.adminGroupUrl,
          REDIS_URL: base.redisUrl,
          LOG_LEVEL: 'info',
          TRUST_PROXY_HOPS: '1',
          ...staffEnv,
        });
        const logs = new LogCapture();
        const telemetry = base.handle('prb-api-admin');
        const app = await createApp(config, {
          logStream: logs,
          ...(telemetry === undefined ? {} : { telemetry }),
          staff: {
            now: () => base.now(),
            notifier: () => options.notifier?.(worldNotifier) ?? worldNotifier,
          },
        });
        try {
          await app.init();
        } catch (error) {
          await app.close().catch(ignore);
          throw error;
        }
        closers.unshift(() => app.close());
        const server = app.getHttpServer() as Server;
        return {
          app,
          server,
          logs,
          send: sender(server),
          runtime: () => app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false }),
        };
      },
      async signedIn(m, name, change = {}) {
        const seeded = await self.staff(name, change);
        return { seeded, cookie: await self.again(m, seeded) };
      },
      again: (m, seeded) => loginStaff(m, seeded, stepOf(base.now().getTime())),
      async sessionOf(m, seeded) {
        const { sessions } = m.runtime();
        const { id } = seeded.account;
        const made = await sessions.create(id, await sessions.generation(id));
        if (made === undefined) throw new Error('no session');
        return `${STAFF_COOKIE}=${made.token}`;
      },
      async pair(a, b, by, state) {
        const id = randomUUID();
        const now = base.now();
        const accounts = pairOf(a, b);
        await withAudit(db, seedContext('duplicate_entry', id), async (trx) => {
          const fields = { name: true, dateOfBirth: true, fatherName: true, motherName: true };
          await insertEntries(trx, { rows: [{ id, ...accounts, score: 95, fields }], now });
          if (state === 'open') return;
          const staffId = by.account.id;
          const reason = 'Same person';
          const decided = await decideEntry(trx, {
            id,
            decision: 'duplicate',
            decidedBy: staffId,
            reason,
            now,
          });
          if (typeof decided === 'string') throw new Error(decided);
          await insertLink(trx, {
            id: randomUUID(),
            ...accounts,
            entryId: id,
            linkedBy: staffId,
            reason,
            now,
          });
        });
        if (state !== 'unlinked') return;
        const result = await withAudit(db, seedContext('duplicate_entry', id), (trx) =>
          unlinkEntry(trx, {
            id,
            unlinkedBy: by.account.id,
            reasonCode: 'different_person',
            reason: 'Different persons',
            now,
          }),
        );
        if (typeof result === 'string') throw new Error(result);
      },
      requests: () =>
        base.central(
          async (c) =>
            (await c.query<Row>('select * from public.contact_request order by requested_at, id'))
              .rows,
        ),
      accountRow: (id) =>
        base.central(
          async (c) =>
            (await c.query<Row>('select * from public.candidate_account where id = $1', [id]))
              .rows[0],
        ),
      async seedRequests(staffId, accountIds) {
        const ids = accountIds.map(() => randomUUID());
        await base.pg.guardOff(CENTRAL, async (c) => {
          for (const [i, accountId] of accountIds.entries()) {
            await c.query(
              'select public.contact_request_open($1, $2, $3, $4, null, $5, $6, $7, $8, null, 100, $9)',
              [
                ids[i],
                accountId,
                'mobile',
                newMobile(i),
                PROOF_KIND,
                PROOF,
                REASON,
                staffId,
                base.now(),
              ],
            );
          }
        });
        return ids;
      },
      async clearRequests() {
        await base.pg.guardOff(CENTRAL, (c) => c.query('delete from public.contact_request'));
      },
    };
    const self: ContactAdminWorld = Object.assign(base, extensions);
    world = self;
  });

  afterEach(async () => {
    world = undefined;
    for (const close of closers.splice(0)) await close();
  });

  afterAll(async () => {
    await pool?.destroy();
    pool = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the contact world runs only in a test');
    return world;
  };
}
