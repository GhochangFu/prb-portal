// The flows world of the audit view tests (R1-28, TC-R1-28-38 and TC-R1-28-87): the files world of
// R1-15 (the candidate group C, PostgreSQL in state A, the S3 store and the synthetic drives) with
// the admin group M on the same PostgreSQL and Redis (as duplicate-world.ts makes M), and SA1. The
// world runs the real flows that write secret values (a candidate sign-in, an Aadhaar number, a
// staff account with a first password, a TOTP enrolment with recovery codes, an upload of a JPEG)
// and keeps each secret value as text forms. Before each test it removes the rows of the staff
// tables (and of the tables that refer to them), as the superuser with no trigger (a test reset).
// This file is test support (no test).
import { parseConnectionUrl, openDatabase } from '@prb/audit';
import { F1 } from '@prb/files/test-support';
import { createStaffPasswordHasher, loadArgon2Params, type StaffPasswordHasher } from '@prb/staff';
import { adminTestEnv, testPassword } from '@prb/testing';
import type { Kysely } from 'kysely';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import {
  P1,
  T1,
  cand,
  confirm,
  link,
  linkOf,
  putFile,
  readDraft,
  setClock,
  start,
  useFilesWorld,
} from './files-world.js';
import { LogCapture } from './helpers.js';
import type { ProfileWorld } from './profile-world.js';
import { stepOf, totpAt } from './staff-totp.js';
import {
  CONSOLE_ORIGIN,
  ENROL,
  ENROL_VERIFY,
  IPA,
  PENDING_COOKIE,
  PENDING_SET_COOKIE,
  SECOND_FACTOR,
  SEEDS,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF,
  STAFF_COOKIE,
  UA,
  seedStaffAccount,
  tokenIn,
  type ApiApp,
  type Seeded,
  type SendOptions,
  type Server,
} from './staff-world.js';

export const CENTRAL_DB = 'prb_central';
// The drive of the upload flow (a drive of the files world, not kpsi26).
export const UPLOAD_DRIVE = 'wbp_cons_2024';
export const AADHAAR = '234567890124';
const CANDIDATE_COOKIE = /^__Host-prb_session=(.+)$/;

export interface Upload {
  url: string;
  bytes: Uint8Array;
}

export interface AuditFlowsWorld {
  base: ProfileWorld;
  m(): Promise<ApiApp>; // M (1 app for each test, made at the first call)
  sa1(): Promise<{ seeded: Seeded; cookie: string }>; // SA1 signed in on M
  registerC1(): Promise<{ id: string; cookie: string }>; // C1 signed in, with 4 profile sections
  setAadhaar(value: string): Promise<void>; // PUT aadhaar of C1
  createStaff(name: 'PA9'): Promise<string>; // SA1 creates PA9; the first password
  enrolTotp(name: 'PA9'): Promise<{ secret: string; recoveryCodes: string[] }>;
  uploadJpeg(): Promise<Upload>; // C1 starts a draft of UPLOAD_DRIVE and uploads the photo F1
  runFlows(): Promise<void>; // the 5 flows in their order
  secrets(): Promise<string[]>; // each kept secret value, in its text forms
}

// The send function of an app of M (as staff-world.ts).
function sender(server: Server): ApiApp['send'] {
  return (method, path, options: SendOptions = {}) => {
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

function ignore(): void {
  // The error of a close of an app that did not start.
}

// The text forms of bytes: base64 and hex.
function byteForms(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  return [buffer.toString('base64'), buffer.toString('hex')];
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useAuditFlowsWorld(): () => AuditFlowsWorld {
  const files = useFilesWorld();
  let hasher: StaffPasswordHasher | undefined;
  let db: Kysely<unknown> | undefined;
  const closers: (() => Promise<unknown>)[] = [];
  let current: AuditFlowsWorld | undefined;

  beforeEach(async () => {
    const base = files();
    hasher ??= await createStaffPasswordHasher(loadArgon2Params({}));
    db ??= openDatabase<unknown>(parseConnectionUrl(base.pg.appUrl), 4);
    // No trigger runs: a test reset, not a change of the portal.
    await base.pg.guardOff(CENTRAL_DB, async (c) => {
      await c.query('delete from public.candidate_link');
      await c.query('delete from public.duplicate_entry');
      await c.query('delete from public.duplicate_check_work');
      await c.query('delete from public.staff_recovery_code');
      await c.query('delete from public.staff_permission_grant');
      await c.query('delete from public.staff_account');
    });
    setClock(base, T1);
    current = makeWorld(base);
  });

  afterEach(async () => {
    current = undefined;
    for (const close of closers.splice(0)) await close();
  });

  afterAll(async () => {
    await db?.destroy();
  });

  function makeWorld(base: ProfileWorld): AuditFlowsWorld {
    const staffEnv: Record<string, string> = { ...adminTestEnv() };
    const kept: string[] = [];
    let m: Promise<ApiApp> | undefined;
    let sa1: Promise<{ seeded: Seeded; cookie: string }> | undefined;
    let c1: { id: string; cookie: string } | undefined;
    let pa9: { email: string; password: string } | undefined;

    const keep = (...values: string[]): void => {
      kept.push(...values);
    };
    // The step 1 of a staff sign-in: the pending cookie (its token is kept).
    const step1 = async (app: ApiApp, email: string, password: string): Promise<string> => {
      const res = await app.send('post', SESSION, { body: { email, password } });
      expect(res.status, res.text).toBe(200);
      const token = tokenIn(res, PENDING_SET_COOKIE);
      if (token === undefined) throw new Error('no pending cookie');
      keep(token);
      return `${PENDING_COOKIE}=${token}`;
    };
    const sessionOf = (res: request.Response): string => {
      const token = tokenIn(res, SESSION_SET_COOKIE);
      if (token === undefined) throw new Error('no session cookie');
      keep(token);
      return `${STAFF_COOKIE}=${token}`;
    };
    const candidate = (): { id: string; cookie: string } => {
      if (c1 === undefined) throw new Error('C1 is not registered');
      return c1;
    };

    const w: AuditFlowsWorld = {
      base,
      m() {
        m ??= (async () => {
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
          const made = await createApp(config, {
            logStream: logs,
            staff: { now: () => base.now() },
          });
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
        })();
        return m;
      },
      sa1() {
        sa1 ??= (async () => {
          if (db === undefined || hasher === undefined) throw new Error('no world');
          const app = await w.m();
          const totpKey = Buffer.from(staffEnv.STAFF_TOTP_KEY ?? '', 'base64');
          const seeded = await seedStaffAccount(
            { db, hasher, totpKey, now: base.now() },
            { ...SEEDS.SA1, password: testPassword('staff') },
          );
          if (seeded.totpSecret === null) throw new Error('SA1 has no 2FA');
          const pending = await step1(app, seeded.account.email, seeded.password);
          const second = await app.send('post', SECOND_FACTOR, {
            body: { code: totpAt(seeded.totpSecret, stepOf(base.now().getTime())) },
            cookie: pending,
          });
          expect(second.status).toBe(204);
          return { seeded, cookie: sessionOf(second) };
        })();
        return sa1;
      },
      async registerC1() {
        const c = await base.c();
        const made = await cand(base, c, P1);
        const token = CANDIDATE_COOKIE.exec(made.cookie)?.[1];
        if (token === undefined) throw new Error('no candidate session');
        keep(token, made.password);
        c1 = { id: made.id, cookie: made.cookie };
        return c1;
      },
      async setAadhaar(value) {
        const res = await base.put('aadhaar', candidate().cookie, { version: 4, aadhaar: value });
        expect(res.status, res.text).toBe(200);
      },
      async createStaff() {
        const app = await w.m();
        const { cookie } = await w.sa1();
        const email = 'pa9@prb.example.test';
        const res = await app.send('post', STAFF, {
          cookie,
          body: { email, name: 'PALLAB DAS', role: 'prb_admin', reason: 'Order 12/2026' },
        });
        expect(res.status, res.text).toBe(201);
        const { initialPassword } = res.body as { initialPassword: string };
        keep(initialPassword);
        pa9 = { email, password: initialPassword };
        return initialPassword;
      },
      async enrolTotp() {
        if (pa9 === undefined) throw new Error('PA9 is not created');
        const app = await w.m();
        const pending = await step1(app, pa9.email, pa9.password);
        const begin = await app.send('post', ENROL, { cookie: pending });
        expect(begin.status, begin.text).toBe(200);
        const { secret } = begin.body as { secret: string };
        keep(secret);
        const verify = await app.send('post', ENROL_VERIFY, {
          body: { code: totpAt(secret, stepOf(base.now().getTime())) },
          cookie: pending,
        });
        expect(verify.status, verify.text).toBe(200);
        sessionOf(verify);
        const { recoveryCodes } = verify.body as { recoveryCodes: string[] };
        for (const code of recoveryCodes) keep(code, code.replaceAll('-', ''));
        return { secret, recoveryCodes };
      },
      async uploadJpeg() {
        const c = await base.c();
        const { cookie } = candidate();
        const started = await start(c, cookie, UPLOAD_DRIVE);
        expect(started.status, started.text).toBe(201);
        const L = linkOf(await link(c, cookie, UPLOAD_DRIVE, 'photo', F1));
        keep(L.url);
        const put = await putFile(L, F1);
        expect(put.status).toBe(200);
        const draft = await readDraft(c, cookie, UPLOAD_DRIVE);
        expect(draft.status, draft.text).toBe(200);
        const done = await confirm(
          c,
          cookie,
          UPLOAD_DRIVE,
          L.uploadId,
          (draft.body as { version: number }).version,
        );
        expect(done.status, done.text).toBe(200);
        return { url: L.url, bytes: F1 };
      },
      async runFlows() {
        await w.registerC1();
        await w.setAadhaar(AADHAAR);
        await w.createStaff('PA9');
        await w.enrolTotp('PA9');
        await w.uploadJpeg();
      },
      async secrets() {
        const values = [
          AADHAAR,
          '2345 6789 0124',
          '$argon2id$',
          'X-Amz-Signature',
          'X-Amz-Credential',
          ...kept,
          ...byteForms(F1),
        ];
        if (c1 !== undefined) {
          const row = await base.profileRow(c1.id);
          const cipher = row?.aadhaar_ciphertext;
          if (!(cipher instanceof Buffer)) throw new Error('no Aadhaar ciphertext');
          values.push(...byteForms(cipher), `\\x${cipher.toString('hex')}`);
        }
        for (const message of base.fs.sent) {
          for (const code of message.text.match(/\b\d{6}\b/g) ?? []) values.push(code);
        }
        return values;
      },
    };
    return w;
  }

  return () => {
    if (current === undefined) throw new Error('the audit flows world runs only in a test');
    return current;
  };
}

// No text has 1 of the values, also not in the escaped form of JSON. The message of a failure
// gives the index of the text and of the value, never the value.
export function expectNoneOf(texts: readonly string[], values: readonly string[]): void {
  texts.forEach((text, t) => {
    values.forEach((value, v) => {
      expect(value.length, `value ${String(v)} is empty`).toBeGreaterThan(0);
      const escaped = JSON.stringify(value).slice(1, -1);
      const found = text.includes(value) || text.includes(escaped);
      expect(found, `text ${String(t)} has the value ${String(v)}`).toBe(false);
    });
  });
}
