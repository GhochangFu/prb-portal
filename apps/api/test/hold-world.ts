// The world W68 of the hold tests (R1-68): the submit world of R1-16 with the 2 zero-fee drives of
// R1-69 (Z0 t_nofee_2024, ZM t_mixfee_2024; recorded before each test), the admin group M with the
// staff accounts of R1-08 (PU4 links and refuses, PA1 unlinks), and the step H68 (runHoldCheck of
// @prb/holds with pools of prb_app) in the test process. The accounts A1 to A5 of the test-case
// file each have the profile P1 and a draft D4z on Z0. The entries of the pairs are written with
// the store functions of @prb/duplicates (an open entry, as the check W8 of R1-08 writes it); the
// link, the refusal and the unlink go through the routes of R1-08 and R1-50. After each test the
// world removes the rows that refer to the accounts and the staff accounts (as the superuser, no
// trigger): the account world removes the accounts before the next test.
import { randomUUID } from 'node:crypto';
import { applicationNumberOf, applicationPrefixOf } from '@prb/application';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { insertEntries, pairOf } from '@prb/duplicates';
import * as holds from '@prb/holds';
import type { HoldCheckRun, HoldDrive } from '@prb/holds';
import { createStaffPasswordHasher, loadArgon2Params, type StaffPasswordHasher } from '@prb/staff';
import { driveDb, withAdmin } from '@prb/test-world';
import { staffTestEnv, testPassword } from '@prb/testing';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import type request from 'supertest';
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import type { ApiApp, LogRecorder, Row } from './account-world.js';
import { driveDatabases, useAdminDriveLogin } from './draft-world.js';
import {
  CANDIDATE_PASSWORD,
  DUPLICATES,
  R1,
  STAFF_SEEDS,
  dd,
  sender,
  type Seeded,
  type StaffApiApp,
  type StaffName,
} from './duplicate-world.js';
import { LogCapture } from './helpers.js';
import type { ProfileWorld } from './profile-world.js';
import { stepOf } from './staff-totp.js';
import {
  loginStaff,
  seedStaffAccount,
  type SendOptions,
  type Server,
  type StaffAccountSeed,
} from './staff-world.js';
import {
  B0,
  D4_SECTIONS,
  P1,
  T1,
  applicationOf,
  cand,
  fillDraft,
  setAccountName,
  setClock,
  submit,
  useSubmitWorld,
  type Cand,
} from './submit-world.js';
import { UL1, ub } from './unlink-world.js';
import { Z0, ZM, feeDrive } from './zero-fee-world.js';

export { R1, UL1, Z0, ZM, T1 };
export type { Row };

const CENTRAL = 'prb_central';
const SETTLE_RUNS = 20;

// The values of the test-case file.
export const RD = 'Same person: the first application stays valid';
export const RB = 'একই ব্যক্তি: প্রথম আবেদন বৈধ থাকবে'.normalize('NFC');
export const HOLDS = (drive: string): string => `/admin/v1/drives/${drive}/holds`;
export const CONS = 'wbp_cons_2024';

export type HoldAccountName = 'A1' | 'A2' | 'A3' | 'A4' | 'A5';

// The staff accounts of the test-case file: the accounts of R1-08 and R1-26, plus PA2 (a
// prb_admin who must change the first password) and PA3 (a second prb_admin). PU1 and PU5 have
// their grants in Z0, as in the test-case file; VO1 too (the drive kpsi26 is not in this world).
export type HoldStaffName = StaffName | 'PA2' | 'PA3';

const HOLD_STAFF: Record<HoldStaffName, Omit<StaffAccountSeed, 'password'>> = {
  ...STAFF_SEEDS,
  PU1: { ...STAFF_SEEDS.PU1, grants: [{ code: 'helpdesk.search', driveCode: 't_nofee_2024' }] },
  PU5: { ...STAFF_SEEDS.PU5, grants: [{ code: 'duplicate.review', driveCode: 't_nofee_2024' }] },
  VO1: { ...STAFF_SEEDS.VO1, grants: [{ code: 'esahaj.kiosk', driveCode: 't_nofee_2024' }] },
  PA2: {
    email: 'pa2@prb.example.test',
    name: 'DIPA GHOSH',
    role: 'prb_admin',
    enrolled: true,
    grants: [],
    mustChange: true,
  },
  PA3: {
    email: 'pa3@prb.example.test',
    name: 'SOMA PAL',
    role: 'prb_admin',
    enrolled: true,
    grants: [],
  },
};

// 1 application row of a seed (seedApp, seedHold).
export interface SeededApp {
  accountId: string;
  registrationNo: string;
  id: string; // application.id
  applicationNo: string;
}

// 1 hold row of seedHold: the held application and the valid application.
export interface SeededHold {
  id: string; // the hold ID
  held: SeededApp;
  valid: SeededApp;
}

// The accounts of the test-case file: the name of each (the profile is P1).
export const ACCOUNTS: Record<HoldAccountName, { name: string }> = {
  A1: { name: 'ANANYA MONDAL' },
  A2: { name: 'ANANYA MANDAL' },
  A3: { name: 'অনন্যা মণ্ডল'.normalize('NFC') },
  A4: { name: 'ANANYA MONDOL' },
  A5: { name: 'RAHUL DAS' },
};

export interface HoldAccount extends Cand {
  name: HoldAccountName | null;
  version: number; // the version of the draft (0: no draft)
}

export interface HoldWorld extends ProfileWorld {
  // T1 + seconds on the clocks of C, M and H68.
  t(seconds: number): void;
  capp(): Promise<ApiApp>; // the app of the candidate group of the test (1 app for each test)
  // A new account with the profile P1 and the name of the row, and the draft D4z on `drive`
  // (default Z0). draft false: no draft.
  account(
    name: HoldAccountName,
    options?: { drive?: string; draft?: boolean },
  ): Promise<HoldAccount>;
  // 2 new matching accounts with drafts on Z0.
  pair(): Promise<[HoldAccount, HoldAccount]>;
  // S(An): log in again, then submit B0 on the drive (default Z0).
  s(account: HoldAccount, drive?: string): Promise<request.Response>;
  // 1 submitted application row of the account, as the superuser with the test actor. No hold
  // row, no rule.
  seedApp(
    account: Cand,
    drive: string,
    state: string,
    paymentState: string,
    submittedAt: string,
  ): Promise<{ id: string; applicationNo: string }>;
  entry(x: Cand, y: Cand): Promise<string>; // e(x,y): the open entry of the pair (new if none)
  link(x: Cand, y: Cand): Promise<string>; // PU4 sends DD(e, duplicate, R1), then settle68()
  refuse(x: Cand, y: Cand): Promise<string>; // PU4 sends DD(e, not_duplicate, R1)
  unlink(x: Cand, y: Cand): Promise<request.Response>; // PA1 sends UB(e, UL1), then settle68()
  staff(name: HoldStaffName): Promise<{ m: StaffApiApp; seeded: Seeded; cookie: string }>;
  // The staff account with no login (for VO1, whose role has no login in M), and M.
  seedStaff(name: HoldStaffName): Promise<{ m: StaffApiApp; seeded: Seeded }>;
  // E6 of the item plan: 1 open hold row in the drive (default Z0), written with SQL as the
  // superuser (the test actor; no rule): a new account with its held application (submitted_at
  // and held_at are heldAt), and the valid application (a new account with an application 60 s
  // before heldAt, or `valid`). The R1-04 trigger writes the outbox rows.
  seedHold(options: { heldAt: string; drive?: string; valid?: SeededApp }): Promise<SeededHold>;
  // As the superuser with the test actor: sets the status of a hold row (released: decided_by
  // is the staff ID and the reason RD; lifted: no decider) and the state of its application.
  setHoldStatus(
    hold: string,
    status: 'released' | 'lifted',
    options?: { drive?: string; decidedBy?: string },
  ): Promise<void>;
  // 1 run of H68. drives: in place of the ready drives of the world.
  runH68(options?: { drives?: () => Promise<HoldDrive[]> }): Promise<HoldCheckRun>;
  settle68(): Promise<void>; // H68 until no work row is left (at most 20 runs)
  readyDrives(): Promise<HoldDrive[]>; // the ready drives, each with the pool of H68
  app(account: Cand, drive?: string): Promise<Row | undefined>; // the application row
  holds(drive?: string): Promise<Row[]>; // application_hold, order by held_at, id
  holdOf(account: Cand, drive?: string): Promise<Row | undefined>; // the last hold of app(account)
  counts(drive: string): Promise<{ events: number; changes: number; outbox: number }>;
  holdWork(): Promise<Row[]>; // hold_check_work, order by id
  reg(account: Cand): Promise<string>; // reg(An): the registration number of the account
  // The default Given G of the queue and decision tests: A1-A2 linked, S(A1) at T1, S(A2) at
  // T1+60 (held). h2 is the ID of hold(A2). The clock stays at T1+60.
  given(): Promise<{ a1: HoldAccount; a2: HoldAccount; h2: string }>;
  centralDb(): Kysely<unknown>; // prb_app on prb_central (the pool of H68)
  driveDb(drive: string): Kysely<unknown>; // prb_app on the drive database (the pool of H68)
  workerLog: LogRecorder;
}

function ignore(): void {
  // The error of a close of an app that did not start.
}

const iso = (seconds: number): string => new Date(Date.parse(T1) + seconds * 1000).toISOString();
export const t1 = iso;

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useHoldWorld(): () => HoldWorld {
  const base = useSubmitWorld();
  let central: Kysely<unknown> | undefined;
  let hasher: StaffPasswordHasher | undefined;
  const pools = new Map<string, Kysely<unknown>>();
  const closers: (() => Promise<unknown>)[] = [];

  beforeEach(async () => {
    const w = base();
    central ??= openDatabase<unknown>(parseConnectionUrl(w.pg.appUrl), 4);
    hasher ??= await createStaffPasswordHasher(loadArgon2Params({}));
    setClock(w, T1);
    await feeDrive(w, Z0);
    await feeDrive(w, ZM);
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close().catch(ignore);
    const w = base();
    // No trigger runs: a test reset, not a change of the portal.
    for (const database of await driveDatabases(w)) {
      await w.pg.guardOff(database, async (c) => {
        await c.query('delete from public.application_hold');
      });
    }
    await w.pg.guardOff(CENTRAL, async (c) => {
      await c.query('delete from public.hold_check_work');
      await c.query('delete from public.candidate_link');
      await c.query('delete from public.duplicate_entry');
      await c.query('delete from public.duplicate_check_work');
      await c.query('delete from public.staff_recovery_code');
      await c.query('delete from public.staff_permission_grant');
      await c.query('delete from public.staff_account');
      await c.query("delete from public.drive_database where drive_code = 'wbps26'");
    });
  });

  afterAll(async () => {
    for (const db of pools.values()) await db.destroy();
    pools.clear();
    await central?.destroy();
  });

  const worlds = new WeakMap<ProfileWorld, HoldWorld>();

  return () => {
    const w0 = base();
    const known = worlds.get(w0);
    if (known !== undefined) return known;
    const centralDb = (): Kysely<unknown> => {
      if (central === undefined) throw new Error('the hold world did not start');
      return central;
    };
    const drivePool = (drive: string): Kysely<unknown> => {
      const name = driveDb(drive);
      let db = pools.get(name);
      if (db === undefined) {
        db = openDatabase<unknown>({ ...parseConnectionUrl(w0.pg.appUrl), database: name }, 4);
        pools.set(name, db);
      }
      return db;
    };
    const staffEnv: Record<string, string> = { ...staffTestEnv() };
    let candidateApp: ApiApp | undefined;
    const app = async (): Promise<ApiApp> => {
      candidateApp ??= await w0.c();
      return candidateApp;
    };
    let adminApp: StaffApiApp | undefined;
    const seeded = new Map<HoldStaffName, Seeded>();
    const sessions = new Map<HoldStaffName, { step: number; cookie: string }>();
    let seeds = 0;

    // As the superuser in 1 transaction of the drive database, with the test actor.
    const asTestActor = <T>(drive: string, run: (c: pg.Client) => Promise<T>): Promise<T> =>
      withAdmin(w0.pg, driveDb(drive), async (c) => {
        await c.query('begin');
        try {
          await c.query(
            "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
          );
          const result = await run(c);
          await c.query('commit');
          return result;
        } catch (error) {
          await c.query('rollback').catch(ignore);
          throw error;
        }
      });

    // 1 application row (no hold row, no rule).
    const appRow = async (
      c: pg.Client,
      drive: string,
      accountId: string,
      state: string,
      paymentState: string,
      submittedAt: string,
    ): Promise<{ id: string; applicationNo: string }> => {
      const seq = await c.query<{ n: string }>(
        "select nextval('public.application_no_seq')::text as n",
      );
      const no = applicationNumberOf(
        applicationPrefixOf(drive),
        2024,
        Number(seq.rows[0]?.n ?? '0'),
      );
      const fee = paymentState === 'not_required' ? '0.00' : '170.00';
      const result = await c.query<{ id: string }>(
        'insert into public.application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, $3, $4::numeric, $5, 1, $6, \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, $7::timestamptz) returning id::text as id',
        [no, accountId, state, fee, paymentState, `${drive}.v1`, submittedAt],
      );
      return { id: result.rows[0]?.id ?? '', applicationNo: no };
    };

    // A new candidate account of a seed (no profile, no session).
    const seedAccount = async (): Promise<{ id: string; registrationNo: string }> => {
      seeds += 1;
      const made = await w0.seedAccount({
        name: 'HOLD SEED',
        dateOfBirth: '1990-01-01',
        mobile: `97${String(seeds).padStart(8, '0')}`,
        email: `hold-seed-${String(seeds)}@example.test`,
        password: CANDIDATE_PASSWORD,
      });
      return { id: made.id, registrationNo: made.registrationNo };
    };

    const admin = async (): Promise<StaffApiApp> => {
      if (adminApp !== undefined) return adminApp;
      const config = loadApiConfig({
        ...w0.env,
        NODE_ENV: 'test',
        API_GROUP: 'admin',
        PORT: '3000',
        CENTRAL_DATABASE_URL: w0.pg.adminGroupUrl,
        REDIS_URL: w0.redisUrl,
        LOG_LEVEL: 'info',
        TRUST_PROXY_HOPS: '1',
        ...staffEnv,
      });
      const logs = new LogCapture();
      const made = await createApp(config, { logStream: logs, staff: { now: () => w0.now() } });
      try {
        await made.init();
        useAdminDriveLogin(made, w0.pg.adminGroupUrl);
      } catch (error) {
        await made.close().catch(ignore);
        throw error;
      }
      closers.unshift(() => made.close());
      const server = made.getHttpServer() as Server;
      adminApp = {
        app: made,
        server,
        logs,
        send: sender(server),
        runtime: () => made.get<StaffRuntime>(STAFF_RUNTIME, { strict: false }),
      };
      return adminApp;
    };

    const decide = async (
      x: Cand,
      y: Cand,
      decision: 'duplicate' | 'not_duplicate',
    ): Promise<string> => {
      const id = await self.entry(x, y);
      const { m, cookie } = await self.staff('PU4');
      const res = await dd(m, id, { decision, reason: R1 }, { cookie });
      expect(res.status, res.text).toBe(200);
      return id;
    };

    const extensions: Omit<HoldWorld, keyof ProfileWorld> = {
      t(seconds) {
        setClock(w0, iso(seconds));
      },
      capp: app,
      async account(name, options = {}) {
        const c = await app();
        const made = await cand(w0, c, P1);
        await setAccountName(w0, made.id, ACCOUNTS[name].name);
        if (options.draft === false) return { ...made, name, version: 0 };
        const filled = await fillDraft(c, made, options.drive ?? Z0, D4_SECTIONS);
        return { ...filled, name };
      },
      async pair() {
        const c = await app();
        const made: HoldAccount[] = [];
        for (let n = 0; n < 2; n += 1) {
          const one = await cand(w0, c, P1);
          made.push({ ...(await fillDraft(c, one, Z0, D4_SECTIONS)), name: null });
        }
        return [made[0] as HoldAccount, made[1] as HoldAccount];
      },
      async s(account, drive = Z0) {
        const c = await app();
        const cookie = await w0.login(c, account.mobile, account.password);
        return submit(c, cookie, drive, B0(account.version));
      },
      seedApp: (account, drive, state, paymentState, submittedAt) =>
        asTestActor(drive, (c) => appRow(c, drive, account.id, state, paymentState, submittedAt)),
      async seedHold(options) {
        const drive = options.drive ?? Z0;
        const before = new Date(Date.parse(options.heldAt) - 60_000).toISOString();
        const validAccount = options.valid === undefined ? await seedAccount() : undefined;
        const heldAccount = await seedAccount();
        return asTestActor(drive, async (c) => {
          let valid = options.valid;
          if (valid === undefined && validAccount !== undefined) {
            const row = await appRow(
              c,
              drive,
              validAccount.id,
              'submitted',
              'not_required',
              before,
            );
            valid = {
              accountId: validAccount.id,
              registrationNo: validAccount.registrationNo,
              ...row,
            };
          }
          if (valid === undefined) throw new Error('no valid application');
          const row = await appRow(
            c,
            drive,
            heldAccount.id,
            'held',
            'not_required',
            options.heldAt,
          );
          const held = {
            accountId: heldAccount.id,
            registrationNo: heldAccount.registrationNo,
            ...row,
          };
          const id = randomUUID();
          await c.query(
            "insert into public.application_hold (id, application_id, valid_application_id, trigger, held_at) values ($1::uuid, $2::bigint, $3::bigint, 'submit', $4::timestamptz)",
            [id, held.id, valid.id, options.heldAt],
          );
          return { id, held, valid };
        });
      },
      setHoldStatus: (hold, status, options = {}) =>
        asTestActor(options.drive ?? Z0, async (c) => {
          const decided =
            status === 'released'
              ? await c.query<{ application_id: string }>(
                  "update public.application_hold set status = 'released', decided_at = held_at + interval '1 minute', decided_by = $2::uuid, decision_reason = $3 where id = $1::uuid returning application_id::text as application_id",
                  [hold, options.decidedBy ?? randomUUID(), RD],
                )
              : await c.query<{ application_id: string }>(
                  "update public.application_hold set status = 'lifted', decided_at = held_at + interval '1 minute' where id = $1::uuid returning application_id::text as application_id",
                  [hold],
                );
          await c.query("update public.application set state = 'submitted' where id = $1::bigint", [
            decided.rows[0]?.application_id,
          ]);
        }),
      async entry(x, y) {
        const pair = pairOf(x.id, y.id);
        const found = await w0.central(
          async (c) =>
            (
              await c.query<{ id: string }>(
                'select id::text as id from public.duplicate_entry where account_a = $1 and account_b = $2',
                [pair.accountA, pair.accountB],
              )
            ).rows[0],
        );
        if (found !== undefined) return found.id;
        const id = randomUUID();
        await withAudit(
          centralDb(),
          {
            actorId: null,
            actorRole: 'system',
            action: 'test.seed',
            objectType: 'duplicate_entry',
            objectId: id,
            ip: null,
          },
          (trx) =>
            insertEntries(trx, {
              rows: [
                {
                  id,
                  ...pair,
                  score: 95,
                  fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
                },
              ],
              now: w0.now(),
            }),
        );
        return id;
      },
      async link(x, y) {
        const id = await decide(x, y, 'duplicate');
        await self.settle68();
        return id;
      },
      refuse: (x, y) => decide(x, y, 'not_duplicate'),
      async unlink(x, y) {
        const id = await self.entry(x, y);
        const { m, cookie } = await self.staff('PA1');
        const res = await ub(m, id, UL1, { cookie });
        expect(res.status, res.text).toBe(200);
        await self.settle68();
        return res;
      },
      async seedStaff(name) {
        const m = await admin();
        let account = seeded.get(name);
        if (account === undefined) {
          if (hasher === undefined) throw new Error('the hold world did not start');
          account = await seedStaffAccount(
            {
              db: centralDb(),
              hasher,
              totpKey: Buffer.from(staffEnv.STAFF_TOTP_KEY ?? '', 'base64'),
              now: w0.now(),
            },
            { ...HOLD_STAFF[name], password: testPassword('staff') },
          );
          seeded.set(name, account);
        }
        return { m, seeded: account };
      },
      async staff(name) {
        const { m, seeded: account } = await self.seedStaff(name);
        // A login for each step of the clock (a code of a step works 1 time).
        const step = stepOf(w0.now().getTime());
        const known = sessions.get(name);
        if (known?.step === step) return { m, seeded: account, cookie: known.cookie };
        const cookie = await loginStaff(m, account, step);
        sessions.set(name, { step, cookie });
        return { m, seeded: account, cookie };
      },
      runH68: (options = {}) =>
        holds.runHoldCheck({
          central: centralDb(),
          drives: options.drives ?? (() => self.readyDrives()),
          logger: w0.workerLog,
          now: () => w0.now(),
        }),
      async settle68() {
        for (let run = 0; run < SETTLE_RUNS; run += 1) {
          if ((await holds.pendingHoldWork(centralDb(), 1)).length === 0) return;
          await self.runH68();
        }
        if ((await holds.pendingHoldWork(centralDb(), 1)).length > 0) {
          throw new Error('hold work rows stay pending after 20 runs');
        }
      },
      async readyDrives() {
        const rows = await w0.central(
          async (c) =>
            (
              await c.query<{ drive_code: string }>(
                'select drive_code from public.drive_database where state = \'ready\' order by drive_code collate "C"',
              )
            ).rows,
        );
        return rows.map((row) => ({ driveCode: row.drive_code, db: drivePool(row.drive_code) }));
      },
      app: (account, drive = Z0) => applicationOf(w0, drive, account.id),
      holds: (drive = Z0) =>
        withAdmin(w0.pg, driveDb(drive), async (c) => {
          const result = await c.query<Row>(
            'select id::text as id, application_id::text as application_id, valid_application_id::text as valid_application_id, trigger, held_at, status, decided_at, decided_by::text as decided_by, decision_reason from public.application_hold order by held_at, id',
          );
          return result.rows;
        }),
      async holdOf(account, drive = Z0) {
        const row = await self.app(account, drive);
        if (row === undefined) return undefined;
        const all = await self.holds(drive);
        return all.filter((hold) => hold.application_id === String(row.id)).at(-1);
      },
      counts: (drive) =>
        withAdmin(w0.pg, driveDb(drive), async (c) => {
          const result = await c.query<{ events: number; changes: number; outbox: number }>(
            'select (select count(*) from public.audit_event)::int as events, (select count(*) from public.audit_change)::int as changes, (select count(*) from public.summary_outbox)::int as outbox',
          );
          const row = result.rows[0];
          if (row === undefined) throw new Error('no counts');
          return row;
        }),
      holdWork: () =>
        w0.central(
          async (c) =>
            (
              await c.query<Row>(
                'select id::text as id, account_id::text as account_id, created_at, processed_at from public.hold_check_work order by id',
              )
            ).rows,
        ),
      async reg(account) {
        const row = await w0.central(
          async (c) =>
            (
              await c.query<{ registration_no: string }>(
                'select registration_no from public.candidate_account where id = $1::uuid',
                [account.id],
              )
            ).rows[0],
        );
        if (row === undefined) throw new Error('no account');
        return row.registration_no;
      },
      async given() {
        const a1 = await self.account('A1');
        const a2 = await self.account('A2');
        await self.link(a1, a2);
        self.t(0);
        const s1 = await self.s(a1);
        expect(s1.status, s1.text).toBe(200);
        self.t(60);
        const s2 = await self.s(a2);
        expect(s2.status, s2.text).toBe(200);
        const hold = await self.holdOf(a2);
        if (typeof hold?.id !== 'string') throw new Error('no hold of A2');
        return { a1, a2, h2: hold.id };
      },
      centralDb,
      driveDb: drivePool,
    };
    const self: HoldWorld = Object.assign(w0, extensions);
    worlds.set(w0, self);
    return self;
  };
}

// The route of the duplicate queue of M (for the tests that read an entry).
export { DUPLICATES };

// The routes of M of the test-case file: HL(d, query), HG(d, h) and HD(d, h, body).
export function hl(
  m: StaffApiApp,
  drive: string,
  options: SendOptions = {},
  query: Record<string, string> | string = '',
): Promise<request.Response> {
  const text = typeof query === 'string' ? query : new URLSearchParams(query).toString();
  return m.send(
    'get',
    `${HOLDS(drive)}${text === '' ? '' : `?${text.replace(/^\?/, '')}`}`,
    options,
  );
}

export function hg(
  m: StaffApiApp,
  drive: string,
  hold: string,
  options: SendOptions = {},
): Promise<request.Response> {
  return m.send('get', `${HOLDS(drive)}/${hold}`, options);
}

export function hd(
  m: StaffApiApp,
  drive: string,
  hold: string,
  body: unknown,
  options: SendOptions = {},
): Promise<request.Response> {
  return m.send('post', `${HOLDS(drive)}/${hold}/decision`, { ...options, body });
}

// The words that no error answer and no header may have (TC-R1-68-69).
const TECHNICAL = [
  'stack',
  'application_hold',
  'decided_by',
  '_check',
  '_key',
  '.ts',
  '/home/',
  ...Object.values(ACCOUNTS).map((account) => account.name),
];

// An error answer: the body keys are exactly error and requestId, and the body and the headers
// have no technical detail and no name of a candidate.
export function plain(res: request.Response): void {
  expect(Object.keys(res.body as object).sort(), res.text).toEqual(['error', 'requestId']);
  const text = `${res.text}\n${JSON.stringify(res.headers)}`;
  for (const word of TECHNICAL) expect(text, word).not.toContain(word);
  expect(text).not.toMatch(/SQLSTATE[^0-9A-Z]*[0-9A-Z]{5}/);
  expect(res.text).not.toMatch(/\bapplication\b/);
}
