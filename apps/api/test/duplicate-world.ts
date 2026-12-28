// The world E8 of the duplicate check tests (R1-08): the profile world of R1-12 (PostgreSQL in
// state A with the drive kpsi26, Redis with FLUSHALL, the candidate group C, the masters M0), the
// admin group M with the staff accounts of R1-07 and R1-08 in the same PostgreSQL, and the worker
// step W8 (runDuplicateCheck of @prb/duplicates with a pool of prb_app) in the test process. Before
// each test it removes the rows of the duplicate tables and of the staff tables.
import type { CandidateAccount } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import {
  decideEntry,
  insertEntries,
  insertLink,
  pairOf,
  pendingWork,
  runDuplicateCheck,
  type DuplicateCheckRun,
  type DuplicateStatus,
} from '@prb/duplicates';
import { createStaffPasswordHasher, loadArgon2Params, type StaffPasswordHasher } from '@prb/staff';
import { adminTestEnv, testPassword } from '@prb/testing';
import type { Kysely } from 'kysely';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, expect } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import { SESSION, type LogRecorder, type Row } from './account-world.js';
import { LogCapture } from './helpers.js';
import { PROFILE, useProfileWorld, type ProfileWorld } from './profile-world.js';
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
  type SendOptions,
  type Server,
  type StaffAccountSeed,
} from './staff-world.js';

export type { StaffApiApp, Seeded };

// The values of the conventions of the test-case file of R1-08.
export const T0 = Date.parse('2026-12-09T10:00:00.000Z');
export const R1 = 'Same person: same photo and same address';
// The mother of each save of the father (the test-case file), unless a test gives another one.
export const MOTHER = 'MITA MONDAL';
export const DUPLICATES = '/admin/v1/duplicates';
export const ORIGIN_M = CONSOLE_ORIGIN;
export const D1 = 'kpsi26';
// The password of each candidate of the world (new for each test process).
export const CANDIDATE_PASSWORD = testPassword('candidate');

// The clock of the account world starts at its own T0 (2026-12-08T10:00:00Z).
const ACCOUNT_T0 = Date.parse('2026-12-08T10:00:00.000Z');
const CENTRAL = 'prb_central';
const SETTLE_RUNS = 20;

export type CandidateName = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10';

export const CANDIDATES: Record<
  CandidateName,
  { name: string; dateOfBirth: string; mobile: string; father: string }
> = {
  C1: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500001',
    father: 'SUBRATA MONDAL',
  },
  C2: {
    name: 'ANANYA MANDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500011',
    father: 'SUBRATA MANDAL',
  },
  C3: {
    name: 'SK. RAHAMAN',
    dateOfBirth: '1999-01-31',
    mobile: '9876500002',
    father: 'ABDUL KARIM',
  },
  C4: {
    name: 'SHAIKH RAHMAN',
    dateOfBirth: '1999-01-31',
    mobile: '9876500003',
    father: 'ABDUL KARIM',
  },
  C5: {
    name: 'RIYA GHOSH',
    dateOfBirth: '2003-08-14',
    mobile: '9876500005',
    father: 'SUBRATA MONDAL',
  },
  C6: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-15',
    mobile: '9876500006',
    father: 'SUBRATA MONDAL',
  },
  C7: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500007',
    father: 'TAPAS GHOSH',
  },
  C8: { name: 'অনন্যা মণ্ডল', dateOfBirth: '2003-08-14', mobile: '9876500008', father: 'সুব্রত মণ্ডল' },
  C9: { name: 'অনন্যা মন্ডল', dateOfBirth: '2003-08-14', mobile: '9876500009', father: 'সূব্রত মন্ডল' },
  C10: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    mobile: '9876500010',
    father: 'SUBRATA MONDAL',
  },
};

export type StaffName = 'SA1' | 'PA1' | 'PU1' | 'VO1' | 'PU4' | 'PU5' | 'PU7';

// The staff accounts of the test-case file: SA1, PA1, PU1 and VO1 of R1-07, PU4 and PU5, and PU7
// of R1-26.
export const STAFF_SEEDS: Record<StaffName, Omit<StaffAccountSeed, 'password'>> = {
  SA1: SEEDS.SA1,
  PA1: SEEDS.PA1,
  PU1: SEEDS.PU1,
  VO1: SEEDS.VO1,
  PU4: {
    email: 'pu4@prb.example.test',
    name: 'MOUMITA SEN',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'duplicate.check', driveCode: null }],
  },
  PU5: {
    email: 'pu5@prb.example.test',
    name: 'PRITAM BOSE',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'duplicate.review', driveCode: D1 }],
  },
  // R1-26: its only grant duplicate.check with no drive; a test revokes it.
  PU7: {
    email: 'pu7@prb.example.test',
    name: 'TAPAN KAR',
    role: 'prb_user',
    enrolled: true,
    grants: [{ code: 'duplicate.check', driveCode: null }],
  },
};

export interface Candidate {
  account: CandidateAccount;
  cookie: string; // K<n>: the Cookie header text of the session
  mobile: string;
}

export interface DuplicateWorld extends ProfileWorld {
  // T0 + seconds on the clocks of C, M and W8 (T0 of R1-08).
  at(seconds: number): void;
  // Registers the candidate with the seed of R1-06 and logs in. saved (default true): the
  // candidate saves the father of its row with PUT /candidate/v1/profile/personal.
  candidate(name: CandidateName, options?: { saved?: boolean }): Promise<Candidate>;
  register(input: { name: string; dateOfBirth: string; mobile: string }): Promise<Candidate>;
  // PUT /candidate/v1/profile/personal with the current version, the father, MITA MONDAL, female,
  // UR and the change.
  saveFather(
    candidate: Candidate,
    fatherName: string,
    change?: Record<string, unknown>,
  ): Promise<request.Response>;
  runW8(): Promise<DuplicateCheckRun>; // 1 run of runDuplicateCheck
  settle(): Promise<void>; // runW8 until pendingWork is empty; at most 20 runs, else an error
  workerLog: LogRecorder; // the logger of W8
  w8Db(): Kysely<unknown>; // the pool of prb_app of W8
  workRows(): Promise<Row[]>;
  entries(): Promise<Row[]>; // duplicate_entry, order by detected_at, id
  entryOf(x: Candidate, y: Candidate): Promise<Row | undefined>;
  links(): Promise<Row[]>;
  // An entry (and its decision and link) written with the store functions in withAudit.
  seedEntry(
    x: Candidate,
    y: Candidate,
    options?: { status?: DuplicateStatus; decidedBy?: Seeded; reason?: string },
  ): Promise<string>;
  // change: a disabled account, or an account that must change its password.
  staff(
    name: StaffName,
    change?: { status?: 'active' | 'disabled'; mustChange?: boolean },
  ): Promise<Seeded>;
  staffEnv: Record<string, string>; // 1 adminTestEnv() for each test
  admin(): Promise<StaffApiApp>; // M with the admin settings of this test and the clock
  staffLogin(app: StaffApiApp, seeded: Seeded): Promise<string>; // the Cookie header text
  // The values of the candidates of this test that a text must not have.
  personalData(): string[];
  expectNoPersonalData(text: string): void;
}

function ignore(): void {
  // The error of a close of an app that did not start.
}

// The send function of an app of M (Origin of the console).
export function sender(server: Server): StaffApiApp['send'] {
  return (method, path, options: SendOptions = {}) => {
    let call = request(server)
      [method](path)
      .set('X-Forwarded-For', options.ip ?? IPA)
      .set('User-Agent', UA);
    if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
    const origin = options.origin === undefined ? ORIGIN_M : options.origin;
    if (origin !== null) call = call.set('Origin', origin);
    for (const [name, value] of Object.entries(options.headers ?? {})) call = call.set(name, value);
    return options.body === undefined ? call : call.send(options.body as object);
  };
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
// drives (R1-26): the drives of the world, default [D1].
export function useDuplicateWorld(
  options: { realClock?: boolean; drives?: string[] } = {},
): () => DuplicateWorld {
  let w8: Kysely<unknown> | undefined;
  let hasher: StaffPasswordHasher | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  const { drives = [D1], ...worldOptions } = options;
  const profile = useProfileWorld({
    ...worldOptions,
    drives,
    async beforeTest(pg) {
      w8 ??= openDatabase<unknown>(parseConnectionUrl(pg.appUrl), 4);
      hasher ??= await createStaffPasswordHasher(loadArgon2Params({}));
      // No trigger runs: a test reset, not a change of the portal.
      await pg.guardOff(CENTRAL, async (c) => {
        // R1-68: the work rows of the hold re-check refer to the accounts.
        await c.query('delete from public.hold_check_work');
        await c.query('delete from public.candidate_link');
        await c.query('delete from public.duplicate_entry');
        await c.query('delete from public.duplicate_check_work');
        await c.query('delete from public.staff_recovery_code');
        await c.query('delete from public.staff_permission_grant');
        await c.query('delete from public.staff_account');
      });
    },
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });

  afterAll(async () => {
    await w8?.destroy();
  });

  const worlds = new WeakMap<ProfileWorld, DuplicateWorld>();

  return () => {
    const base = profile();
    const known = worlds.get(base);
    if (known !== undefined) return known;
    const db = (): Kysely<unknown> => {
      if (w8 === undefined) throw new Error('the duplicate world did not start');
      return w8;
    };
    const staffHasher = (): StaffPasswordHasher => {
      if (hasher === undefined) throw new Error('the duplicate world did not start');
      return hasher;
    };
    const baseAt = base.at.bind(base);
    const staffEnv: Record<string, string> = { ...adminTestEnv() };
    const known_: {
      names: string[];
      fathers: string[];
      mothers: string[];
      mobiles: string[];
      emails: string[];
    } = {
      names: [],
      fathers: [],
      mothers: [],
      mobiles: [],
      emails: [],
    };
    const dates: string[] = [];
    let candidateApp: Awaited<ReturnType<ProfileWorld['c']>> | undefined;
    const app = async () => {
      candidateApp ??= await base.c();
      return candidateApp;
    };

    const extensions: Omit<DuplicateWorld, keyof ProfileWorld> & Pick<ProfileWorld, 'at'> = {
      at(seconds) {
        baseAt((T0 - ACCOUNT_T0) / 1000 + seconds);
      },
      async candidate(name, candidateOptions = {}) {
        const row = CANDIDATES[name];
        const made = await self.register(row);
        if (candidateOptions.saved ?? true) {
          const res = await self.saveFather(made, row.father);
          expect(res.status).toBe(200);
        }
        return made;
      },
      async register(input) {
        const email = `c${input.mobile}@example.test`;
        known_.names.push(input.name);
        known_.mobiles.push(input.mobile);
        known_.emails.push(email);
        dates.push(input.dateOfBirth);
        const account = await base.seedAccount({ ...input, email, password: CANDIDATE_PASSWORD });
        const cookie = await base.login(await app(), input.mobile, CANDIDATE_PASSWORD);
        return { account, cookie, mobile: input.mobile };
      },
      async saveFather(candidate, fatherName, change = {}) {
        known_.fathers.push(fatherName);
        const motherName = change.motherName ?? MOTHER;
        if (typeof motherName === 'string') known_.mothers.push(motherName);
        await app();
        const row = await base.profileRow(candidate.account.id);
        const version = typeof row?.version === 'number' ? row.version : 0;
        return base.put('personal', candidate.cookie, {
          version,
          fatherName,
          motherName: MOTHER,
          gender: 'female',
          category: 'UR',
          maritalStatus: 'unmarried',
          husbandName: null,
          religion: null,
          religionOther: null,
          community: null,
          obcCommunity: null,
          ...change,
        });
      },
      runW8: () => runDuplicateCheck({ db: db(), logger: base.workerLog, now: () => base.now() }),
      async settle() {
        for (let run = 0; run < SETTLE_RUNS; run += 1) {
          if ((await pendingWork(db(), 1)).length === 0) return;
          await self.runW8();
        }
        if ((await pendingWork(db(), 1)).length > 0) {
          throw new Error('work items stay pending after 20 runs');
        }
      },
      w8Db: db,
      workRows: () =>
        base.central(
          async (c) =>
            (
              await c.query<Row>(
                'select id::text as id, account_id::text as account_id, created_at, processed_at from public.duplicate_check_work order by id',
              )
            ).rows,
        ),
      entries: () =>
        base.central(
          async (c) =>
            (
              await c.query<Row>(
                'select id::text as id, account_a::text as account_a, account_b::text as account_b, score, match_fields, status, detected_at, decided_at, decided_by::text as decided_by, decision_reason from public.duplicate_entry order by detected_at, id',
              )
            ).rows,
        ),
      async entryOf(x, y) {
        const { accountA, accountB } = pairOf(x.account.id, y.account.id);
        return (await self.entries()).find(
          (row) => row.account_a === accountA && row.account_b === accountB,
        );
      },
      links: () =>
        base.central(
          async (c) =>
            (
              await c.query<Row>(
                'select id::text as id, account_a::text as account_a, account_b::text as account_b, entry_id::text as entry_id, linked_at, linked_by::text as linked_by from public.candidate_link order by linked_at, id',
              )
            ).rows,
        ),
      async seedEntry(x, y, entryOptions = {}) {
        const id = randomUUID();
        const status = entryOptions.status ?? 'open';
        const now = base.now();
        await withAudit(
          db(),
          {
            actorId: null,
            actorRole: 'system',
            action: 'test.seed',
            objectType: 'duplicate_entry',
            objectId: id,
            ip: null,
          },
          async (trx) => {
            const pair = pairOf(x.account.id, y.account.id);
            await insertEntries(trx, {
              rows: [
                {
                  id,
                  ...pair,
                  score: 95,
                  fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
                },
              ],
              now,
            });
            if (status === 'open') return;
            const decidedBy = entryOptions.decidedBy;
            if (decidedBy === undefined) throw new Error('a decided entry needs decidedBy');
            const decided = await decideEntry(trx, {
              id,
              decision: status,
              decidedBy: decidedBy.account.id,
              reason: entryOptions.reason ?? R1,
              now,
            });
            if (typeof decided === 'string') throw new Error(decided);
            if (status === 'duplicate') {
              await insertLink(trx, {
                id: randomUUID(),
                ...pair,
                entryId: id,
                linkedBy: decidedBy.account.id,
                reason: entryOptions.reason ?? R1,
                now,
              });
            }
          },
        );
        return id;
      },
      staff(name, change = {}) {
        return seedStaffAccount(
          {
            db: db(),
            hasher: staffHasher(),
            totpKey: Buffer.from(staffEnv.STAFF_TOTP_KEY ?? '', 'base64'),
            now: base.now(),
          },
          { ...STAFF_SEEDS[name], password: testPassword('staff'), ...change },
        );
      },
      staffEnv,
      async admin() {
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
      staffLogin: (adminApp, seeded) => loginStaff(adminApp, seeded, stepOf(base.now().getTime())),
      personalData: () => [
        ...known_.names,
        ...known_.names.map((name) => name.normalize('NFC')),
        ...dates,
        ...known_.fathers,
        ...known_.mothers,
        ...known_.mobiles,
        ...known_.emails,
        R1,
      ],
      expectNoPersonalData(text) {
        self.personalData().forEach((value, index) => {
          const escaped = JSON.stringify(value).slice(1, -1);
          const found = text.includes(value) || text.includes(escaped);
          expect(found, `personal value ${String(index)} is in the text`).toBe(false);
        });
      },
    };
    const self: DuplicateWorld = Object.assign(base, extensions);
    // The clock of the world starts at T0 of R1-08.
    self.at(0);
    worlds.set(base, self);
    return self;
  };
}

// The routes of the candidate group that the tests of R1-08 use.
export { PROFILE, SESSION };

// The routes of M of the test-case file: DL(q), DG(e) and DD(e, body).
export function dl(
  m: StaffApiApp,
  options: SendOptions = {},
  query = '',
): Promise<request.Response> {
  return m.send('get', `${DUPLICATES}${query}`, options);
}

export function dg(
  m: StaffApiApp,
  id: string,
  options: SendOptions = {},
): Promise<request.Response> {
  return m.send('get', `${DUPLICATES}/${id}`, options);
}

export function dd(
  m: StaffApiApp,
  id: string,
  body: unknown,
  options: SendOptions = {},
): Promise<request.Response> {
  return m.send('post', `${DUPLICATES}/${id}/decision`, { ...options, body });
}

// ALL3: DL({}), DG(e12) and DD(e12, { decision: 'duplicate', reason: R1 }) with the options.
export async function all3(
  m: StaffApiApp,
  e12: string,
  options: SendOptions = {},
): Promise<request.Response[]> {
  return [
    await dl(m, options),
    await dg(m, e12, options),
    await dd(m, e12, { decision: 'duplicate', reason: R1 }, options),
  ];
}

// C1 and C2 with their fathers, and the open entry e12 of the check.
export async function withE12(
  w: DuplicateWorld,
): Promise<{ c1: Candidate; c2: Candidate; e12: string }> {
  const c1 = await w.candidate('C1');
  const c2 = await w.candidate('C2');
  await w.settle();
  const row = await w.entryOf(c1, c2);
  if (typeof row?.id !== 'string') throw new Error('no entry e12');
  return { c1, c2, e12: row.id };
}

// M and the logged-in session of the staff account.
export async function loggedIn(
  w: DuplicateWorld,
  name: StaffName,
  app?: StaffApiApp,
): Promise<{ m: StaffApiApp; seeded: Seeded; cookie: string }> {
  const seeded = await w.staff(name);
  const m = app ?? (await w.admin());
  return { m, seeded, cookie: await w.staffLogin(m, seeded) };
}
