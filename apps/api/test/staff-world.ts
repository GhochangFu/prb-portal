// The world of the staff tests of the admin group (R1-07): a PostgreSQL in state A with the drives
// kpsi26 and wbpc26 for each test file (no staff row before each test), an own Redis for each test
// file (FLUSHALL before each test), the settings S7 with new keys for each test, a fake clock at
// T0, apps of the admin group M with the probe routes, the staff accounts of the test-case file,
// and the audit helpers. It has the shape of account-world.ts, but it imports nothing from it.
import { randomUUID } from 'node:crypto';
import type { INestApplication, Type } from '@nestjs/common';
import { withAudit, type AuditContext } from '@prb/audit';
import {
  enableTotp,
  encryptTotpSecret,
  findStaffById,
  insertGrant,
  insertStaffAccount,
  loadArgon2Params,
  createStaffPasswordHasher,
  setTotpSecret,
  updateStaffPassword,
  updateStaffStatus,
  type StaffAccount,
  type StaffPasswordHasher,
  type StaffRole,
  type StaffStatus,
} from '@prb/staff';
import type { Telemetry } from '@prb/telemetry';
import { MIGRATOR, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { dumpRedis, adminTestEnv, startOwnRedis, testPassword, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import type { StaffAppOptions, StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import { LogCapture, UUID_V4 } from './helpers.js';
import { StaffProbeModule, resetProbeCalls } from './staff-probes.js';
import { newSecret, stepOf, totpAt } from './staff-totp.js';

// The values of the conventions of the test-case file.
export const T0 = Date.parse('2026-12-08T10:00:00.000Z');
export const IPA = '203.0.113.7';
export const IPB = '203.0.113.8';
export const UA = 'prb-test/1.0';
export const CONSOLE_ORIGIN = 'https://console.prb.example.test';
// The default of STAFF_FIRST_PASSWORD_TTL_SECONDS (72 h), in milliseconds.
export const FIRST_PASSWORD_TTL_MS = 259_200_000;
// The test passwords: new for each test process (no password text in the repository).
export const Q1 = testPassword('staff');
export const Q2 = testPassword('staff');
export const Q3 = testPassword('staff');
export const Q4 = testPassword('staff');
export const Q5 = testPassword('staff');
export const Q6 = testPassword('staff');
export const Q7 = testPassword('staff');
export const Q8 = testPassword('staff');
export const Q9 = testPassword('staff');

// The drives of the world (state ready). zz99 is not a drive.
export const D1 = 'kpsi26';
export const D2 = 'wbpc26';

// The cookies of the staff login.
export const STAFF_COOKIE = '__Host-prb_staff';
export const PENDING_COOKIE = '__Host-prb_staff_pending';

// The routes of the admin group.
export const ME = '/admin/v1/me';
export const SESSION = '/admin/v1/session';
export const SECOND_FACTOR = '/admin/v1/session/second-factor';
export const ENROL = '/admin/v1/session/enrol';
export const ENROL_VERIFY = '/admin/v1/session/enrol/verify';
export const STAFF = '/admin/v1/staff';

// The Set-Cookie texts of the staff login: 43 characters of base64url.
export const PENDING_SET_COOKIE =
  /^__Host-prb_staff_pending=([A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=300$/;
export const SESSION_SET_COOKIE =
  /^__Host-prb_staff=([A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict$/;

export { totpAt as code, newSecret, stepOf };

export type SeedName = 'SA1' | 'SA2' | 'PA1' | 'PU1' | 'PU2' | 'PU3' | 'VO1';
export type Server = Parameters<typeof request>[0];
export type Row = Record<string, unknown>;

export interface Seeded {
  account: StaffAccount;
  password: string;
  totpSecret: string | null; // K_<name> (base32), null when the 2FA is not enrolled
}

export interface GrantSeed {
  code: string;
  driveCode: string | null; // null: a grant with no drive (R1-08)
  boardCode?: string;
  venueCode?: string;
}

interface AccountSeed {
  email: string;
  name: string;
  role: StaffRole;
  password: string;
  enrolled: boolean;
  grants: GrantSeed[];
}

// The accounts of the test-case file.
export const SEEDS: Record<SeedName, AccountSeed> = {
  SA1: {
    email: 'sa1@prb.example.test',
    name: 'RINA DAS',
    role: 'super_admin',
    password: Q1,
    enrolled: true,
    grants: [],
  },
  SA2: {
    email: 'sa2@prb.example.test',
    name: 'TAPAS GHOSH',
    role: 'super_admin',
    password: Q2,
    enrolled: true,
    grants: [],
  },
  PA1: {
    email: 'pa1@prb.example.test',
    name: 'ARUP SEN',
    role: 'prb_admin',
    password: Q3,
    enrolled: true,
    grants: [],
  },
  PU1: {
    email: 'pu1@prb.example.test',
    name: 'MITA ROY',
    role: 'prb_user',
    password: Q4,
    enrolled: true,
    grants: [{ code: 'helpdesk.search', driveCode: D1 }],
  },
  PU2: {
    email: 'pu2@prb.example.test',
    name: 'SOMA PAUL',
    role: 'prb_user',
    password: Q5,
    enrolled: true,
    grants: [{ code: 'verification.work', driveCode: D1, boardCode: 'B1' }],
  },
  PU3: {
    email: 'pu3@prb.example.test',
    name: 'BIKASH SAHA',
    role: 'prb_user',
    password: Q6,
    enrolled: false,
    grants: [],
  },
  VO1: {
    email: 'vo1@prb.example.test',
    name: 'JOYDEEP MAITY',
    role: 'vle_operator',
    password: Q7,
    enrolled: true,
    grants: [{ code: 'esahaj.kiosk', driveCode: D1 }],
  },
};

export interface SendOptions {
  body?: unknown;
  cookie?: string;
  ip?: string; // default IPA (X-Forwarded-For)
  origin?: string | null; // default CONSOLE_ORIGIN; null sends no Origin
  headers?: Record<string, string>;
}

export interface ApiApp {
  app: INestApplication;
  server: Server;
  logs: LogCapture;
  // Each request has X-Forwarded-For (default IPA), User-Agent prb-test/1.0 and the header Origin
  // https://console.prb.example.test (origin: null sends no Origin).
  send(
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    options?: SendOptions,
  ): Promise<request.Response>;
  runtime(): StaffRuntime;
}

export interface StaffWorld {
  env: Record<string, string>; // S7
  pg: AuditWorld;
  redis: Redis;
  ownRedis: OwnRedis;
  at(seconds: number): void;
  now(): Date;
  step(): number; // the TOTP step of the clock
  configure(changes: Record<string, string>): void; // for the next apps
  // An app of the admin group M with StaffProbeModule.
  // telemetry: the handle of the app (R1-40). notifier: wraps the notifier of the app (R1-45: a
  // recorder of the jobs).
  m(options?: {
    modules?: Type[];
    hasher?: StaffAppOptions['hasher'];
    notifier?: StaffAppOptions['notifier'];
    telemetry?: Telemetry;
    auditTimeouts?: StaffAppOptions['auditTimeouts'];
  }): Promise<ApiApp>;
  // The accounts of the test-case file, with insertStaffAccount, updateStaffPassword (mustChange
  // false, or the change), setTotpSecret, enableTotp and insertGrant in withAudit (a system context
  // 'test.seed').
  seed(name: SeedName, change?: { status?: StaffStatus; mustChange?: boolean }): Promise<Seeded>;
  seedAccount(input: {
    email: string;
    name: string;
    role: StaffRole;
    enrolled: boolean;
    password?: string;
    grants?: GrantSeed[];
    status?: StaffStatus;
    mustChange?: boolean;
  }): Promise<Seeded>;
  // A session made with the session store of the app (for the tests before the login routes).
  sessionFor(app: ApiApp, seeded: Seeded): Promise<string>; // the Cookie header text
  // Step 1 of the account (POST /admin/v1/session with its e-mail and password, or the given
  // password). pending is the Cookie header text of the pending cookie of the answer, or undefined
  // when the answer has no pending cookie. cookie: more cookies of the request.
  step1(
    app: ApiApp,
    seeded: Seeded,
    options?: { ip?: string; password?: string; cookie?: string },
  ): Promise<{ res: request.Response; pending: string | undefined }>;
  // Log in the account: step 1, then the second factor with code(K, step of the clock). Expects
  // 200 and 204. Gives the Cookie header text of the session cookie. cookie: more cookies of the 2
  // requests (for example a session cookie of an earlier login).
  login(app: ApiApp, seeded: Seeded, options?: { ip?: string; cookie?: string }): Promise<string>;
  // The enrolment of an account with no 2FA: step 1, the enrolment start, then the verify with
  // code(secret, step of the clock). Expects 200, 200 and 200. Gives the secret, the 10 recovery
  // codes and the Cookie header text of the session cookie.
  enrol(
    app: ApiApp,
    seeded: Seeded,
    options?: { ip?: string },
  ): Promise<{ secret: string; recoveryCodes: string[]; cookie: string }>;
  // The audit helpers see only the rows of the running test (a watermark, as in account-world).
  auditCounts(): Promise<{ event: number; change: number }>;
  auditEvents(action?: string): Promise<Row[]>; // ordered by id
  auditChanges(table?: string): Promise<Row[]>; // ordered by id
  central<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>; // the superuser on prb_central
  // A direct SQL change as prb_migrator, in 1 transaction with the test actor of R1-03 (actor
  // test-actor, role system, a reason).
  asMigrator<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>;
  // docker stop of the own Redis. The world starts it again after the test.
  stopRedis(): Promise<void>;
  keys(pattern: string): Promise<string[]>;
  dump(): Promise<string>;
}

const CENTRAL = 'prb_central';
// The context of the seed writes.
const SEED_CONTEXT: AuditContext = {
  actorId: null,
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'staff_account',
  ip: null,
};

function ignore(): void {
  // The errors of a closed Redis connection. The client connects again or is closed.
}

// The send function of an app (see ApiApp.send).
function sender(server: Server): ApiApp['send'] {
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

// The values of the header Set-Cookie of an answer (an empty list when it has none).
export function setCookiesOf(res: request.Response): string[] {
  const value = res.headers['set-cookie'] as unknown;
  if (typeof value === 'string') return [value];
  return Array.isArray(value) ? (value as string[]) : [];
}

// The token of the cookie of the Set-Cookie texts of an answer that match the pattern, or
// undefined when no text matches. More than 1 match is an error of the test.
export function tokenIn(res: request.Response, pattern: RegExp): string | undefined {
  const matches = setCookiesOf(res)
    .map((text) => pattern.exec(text))
    .filter((match) => match !== null);
  expect(matches.length).toBeLessThanOrEqual(1);
  return matches[0]?.[1];
}

// The log lines of an app as objects.
export function records(app: { logs: LogCapture }): Record<string, unknown>[] {
  return app.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

// The log lines of an app with the event.
export function eventsOf(app: { logs: LogCapture }, event: string): Record<string, unknown>[] {
  return records(app).filter((line) => line.event === event);
}

// The session keys of Redis (staff:sess:<h>), without the account sets and the generations.
export async function staffSessionKeys(w: StaffWorld): Promise<string[]> {
  return (await w.keys('staff:sess:*')).filter((key) => /^staff:sess:[0-9a-f]{64}$/.test(key));
}

// An error answer with the status and the code, and a body with exactly error and requestId.
export function expectError(res: request.Response, status: number, error: string): void {
  expect(res.status).toBe(status);
  expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
  expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
}

// The text does not contain a secret, also not in the escaped form of JSON. The message of a
// failure gives the index of the secret, never the secret.
export function expectNoSecret(text: string, secrets: readonly string[]): void {
  secrets.forEach((secret, index) => {
    expect(secret.length, `secret ${String(index)} is empty`).toBeGreaterThan(0);
    const escaped = JSON.stringify(secret).slice(1, -1);
    const found = text.includes(secret) || text.includes(escaped);
    expect(found, `secret ${String(index)} is in the text`).toBe(false);
  });
}

// The row of staff_account with the id (all columns), read as the superuser.
export async function staffRow(w: StaffWorld, id: string): Promise<Row | undefined> {
  return w.central(
    async (c) =>
      (await c.query<Row>('select * from public.staff_account where id = $1', [id])).rows[0],
  );
}

// The rows of staff_account (all columns), ordered by the e-mail, read as the superuser.
export async function staffRows(w: StaffWorld): Promise<Row[]> {
  return w.central(
    async (c) => (await c.query<Row>('select * from public.staff_account order by email')).rows,
  );
}

// The rows of staff_permission_grant of the account (all columns, also the revoked rows),
// ordered by granted_at and id, read as the superuser.
export async function grantRows(w: StaffWorld, accountId: string): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select id::text as id, account_id::text as account_id, code, drive_code, board_code, venue_code, granted_at, revoked_at from public.staff_permission_grant where account_id = $1 order by granted_at, id',
          [accountId],
        )
      ).rows,
  );
}

// "The actor context of X from ip" of the test-case file.
export function expectActor(
  row: Row,
  account: StaffAccount,
  ip: string,
  res: request.Response,
): void {
  expect(row).toMatchObject({
    actor_id: account.id,
    actor_role: account.role,
    ip,
    device: UA,
    request_id: res.headers['x-request-id'],
  });
}

// Runs fn while a trigger refuses each insert of an audit_event row with the action (a failed
// audit write). The trigger, its function and its table are removed after fn. It needs only the
// superuser connection of the world (R1-26 uses it with the duplicate world).
export async function withBlockedAudit<T>(
  w: { central: StaffWorld['central'] },
  action: string,
  fn: () => Promise<T>,
): Promise<T> {
  await w.central(async (c) => {
    await c.query('create table public.test_blocked_audit (action text primary key)');
    await c.query('insert into public.test_blocked_audit (action) values ($1)', [action]);
    await c.query(
      "create function public.test_block_audit() returns trigger language plpgsql security definer set search_path = public as $$ begin if exists (select 1 from public.test_blocked_audit where test_blocked_audit.action = new.action) then raise exception 'test: audit blocked'; end if; return new; end $$",
    );
    await c.query(
      'create trigger test_block_audit before insert on public.audit_event for each row execute function public.test_block_audit()',
    );
  });
  try {
    return await fn();
  } finally {
    await w.central(async (c) => {
      await c.query('drop trigger test_block_audit on public.audit_event');
      await c.query('drop function public.test_block_audit()');
      await c.query('drop table public.test_blocked_audit');
    });
  }
}

// The input of seedStaffAccount.
export interface StaffAccountSeed {
  email: string;
  name: string;
  role: StaffRole;
  password: string;
  enrolled: boolean;
  grants: GrantSeed[];
  status?: StaffStatus;
  mustChange?: boolean;
}

// The staff account, with insertStaffAccount, updateStaffPassword (mustChange false, or the
// change), setTotpSecret, enableTotp and insertGrant in withAudit (a system context 'test.seed').
// The R1-08 world seeds its staff accounts with it in the PostgreSQL of the candidate world.
export async function seedStaffAccount(
  deps: { db: Kysely<unknown>; hasher: StaffPasswordHasher; totpKey: Buffer; now: Date },
  input: StaffAccountSeed,
): Promise<Seeded> {
  const at = deps.now;
  const passwordHash = await deps.hasher.hash(input.password);
  const totpSecret = input.enrolled ? newSecret() : null;
  const id = randomUUID();
  await withAudit(deps.db, { ...SEED_CONTEXT, objectId: id }, async (trx) => {
    // A first password ends 72 h after the seed (the default of
    // STAFF_FIRST_PASSWORD_TTL_SECONDS).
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
      ...(input.mustChange === true
        ? { mustChange: true, firstPasswordExpiresAt }
        : { mustChange: false }),
      now: at,
    });
    if (totpSecret !== null) {
      const totpSecretEnc = encryptTotpSecret(deps.totpKey, totpSecret, id);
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
        venueCode: grant.venueCode ?? null,
        now: at,
      });
    }
    if (input.status === 'disabled') {
      await updateStaffStatus(trx, { id, from: 'active', to: 'disabled', now: at });
    }
  });
  const account = await findStaffById(deps.db, id);
  if (account === undefined) throw new Error('the seed made no account');
  return { account, password: input.password, totpSecret };
}

// Log in the account: step 1 (POST /admin/v1/session with its e-mail and password), then the
// second factor with code(K, step). Expects 200 and 204. Gives the Cookie header text of the
// session cookie. cookie: more cookies of the 2 requests.
export async function loginStaff(
  app: Pick<ApiApp, 'send'>,
  seeded: Seeded,
  step: number,
  options: { ip?: string; cookie?: string } = {},
): Promise<string> {
  const secret = seeded.totpSecret;
  if (secret === null) throw new Error('the account has no 2FA');
  const res = await app.send('post', SESSION, {
    body: { email: seeded.account.email, password: seeded.password },
    ip: options.ip ?? IPA,
    ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
  });
  expect(res.status).toBe(200);
  const token = tokenIn(res, PENDING_SET_COOKIE);
  if (token === undefined) throw new Error('no pending cookie');
  const pending = `${PENDING_COOKIE}=${token}`;
  const cookie = options.cookie === undefined ? pending : `${pending}; ${options.cookie}`;
  const second = await app.send('post', SECOND_FACTOR, {
    body: { code: totpAt(secret, step) },
    ip: options.ip ?? IPA,
    cookie,
  });
  expect(second.status).toBe(204);
  const session = tokenIn(second, SESSION_SET_COOKIE);
  if (session === undefined) throw new Error('no session cookie');
  return `${STAFF_COOKIE}=${session}`;
}

// Registers the hooks of the test file. Before each test there is no staff row and Redis is
// empty, so each test can run alone. The returned function gives the world of the running test.
// drives: the drive databases of state A (default D1 and D2).
export function useStaffWorld(options: { drives?: string[] } = {}): () => StaffWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let pgWorld: AuditWorld | undefined;
  let db: Kysely<unknown> | undefined;
  let hasher: StaffPasswordHasher | undefined;
  let world: StaffWorld | undefined;
  let redisStopped = false;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    const [redis, audit, made] = await Promise.all([
      startOwnRedis(),
      startAuditWorld(),
      createStaffPasswordHasher(loadArgon2Params({})),
    ]);
    own = redis;
    admin = new Redis(own.url);
    admin.on('error', ignore);
    pgWorld = audit;
    hasher = made;
    await audit.stateA(...(options.drives ?? [D1, D2]));
    db = audit.appDb(CENTRAL);
  });

  afterAll(async () => {
    admin?.disconnect();
    await own?.stop();
    await pgWorld?.stop();
  });

  beforeEach(async () => {
    if (
      own === undefined ||
      admin === undefined ||
      pgWorld === undefined ||
      db === undefined ||
      hasher === undefined
    ) {
      throw new Error('the staff world did not start');
    }
    const ownRedis = own;
    const client = admin;
    const audit = pgWorld;
    const appDb = db;
    const passwordHasher = hasher;
    await client.flushall();
    resetProbeCalls();
    // No staff row. The rows go without a trigger (a test reset, not a change of the portal).
    await audit.guardOff(CENTRAL, async (c) => {
      await c.query('delete from public.staff_recovery_code');
      await c.query('delete from public.staff_permission_grant');
      await c.query('delete from public.staff_account');
    });
    // The watermark of the audit helpers: the highest id of each audit table before the test.
    const watermark = await withAdmin(audit, CENTRAL, async (c) => {
      const result = await c.query<{ event: string; change: string }>(
        'select (select coalesce(max(id), 0) from audit_event)::text as event, (select coalesce(max(id), 0) from audit_change)::text as change',
      );
      const row = result.rows[0];
      if (row === undefined) throw new Error('no watermark');
      return row;
    });

    let current = T0;
    const now = (): Date => new Date(current);

    const apiEnv = (): Record<string, string> => ({
      ...w.env,
      API_GROUP: 'admin',
      PORT: '3000',
      CENTRAL_DATABASE_URL: audit.adminGroupUrl,
      REDIS_URL: ownRedis.url,
      LOG_LEVEL: 'info',
    });

    const seedWith = (input: StaffAccountSeed): Promise<Seeded> =>
      seedStaffAccount(
        {
          db: appDb,
          hasher: passwordHasher,
          totpKey: Buffer.from(w.env.STAFF_TOTP_KEY ?? '', 'base64'),
          now: now(),
        },
        input,
      );

    const w: StaffWorld = {
      env: {
        NODE_ENV: 'test',
        TRUST_PROXY_HOPS: '1',
        ...adminTestEnv(),
      },
      pg: audit,
      redis: client,
      ownRedis,
      at(seconds) {
        current = T0 + seconds * 1000;
      },
      now,
      step: () => stepOf(current),
      configure(changes) {
        w.env = { ...w.env, ...changes };
      },
      async m(options = {}) {
        const config = loadApiConfig(apiEnv());
        const logs = new LogCapture();
        const app = await createApp(config, {
          logStream: logs,
          ...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
          modules: [StaffProbeModule, ...(options.modules ?? [])],
          staff: {
            now,
            ...(options.hasher === undefined ? {} : { hasher: options.hasher }),
            ...(options.notifier === undefined ? {} : { notifier: options.notifier }),
            ...(options.auditTimeouts === undefined
              ? {}
              : { auditTimeouts: options.auditTimeouts }),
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
      seed(name, change = {}) {
        const seed = SEEDS[name];
        return seedWith({ ...seed, ...change });
      },
      seedAccount(input) {
        return seedWith({
          ...input,
          password: input.password ?? testPassword('staff'),
          grants: input.grants ?? [],
        });
      },
      async sessionFor(app, seeded) {
        const { sessions } = app.runtime();
        const id = seeded.account.id;
        const made = await sessions.create(id, await sessions.generation(id));
        if (made === undefined) throw new Error('no session');
        return `${STAFF_COOKIE}=${made.token}`;
      },
      async step1(app, seeded, options = {}) {
        const res = await app.send('post', SESSION, {
          body: {
            email: seeded.account.email,
            password: options.password ?? seeded.password,
          },
          ip: options.ip ?? IPA,
          ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        });
        const token = tokenIn(res, PENDING_SET_COOKIE);
        return { res, pending: token === undefined ? undefined : `${PENDING_COOKIE}=${token}` };
      },
      login: (app, seeded, options = {}) => loginStaff(app, seeded, w.step(), options),
      async enrol(app, seeded, options = {}) {
        const ip = options.ip ?? IPA;
        const { res, pending } = await w.step1(app, seeded, { ip });
        expect(res.status).toBe(200);
        if (pending === undefined) throw new Error('no pending cookie');
        const start = await app.send('post', ENROL, { ip, cookie: pending });
        expect(start.status).toBe(200);
        const { secret } = start.body as { secret: string };
        const verify = await app.send('post', ENROL_VERIFY, {
          body: { code: totpAt(secret, w.step()) },
          ip,
          cookie: pending,
        });
        expect(verify.status).toBe(200);
        const token = tokenIn(verify, SESSION_SET_COOKIE);
        if (token === undefined) throw new Error('no session cookie');
        const { recoveryCodes } = verify.body as { recoveryCodes: string[] };
        return { secret, recoveryCodes, cookie: `${STAFF_COOKIE}=${token}` };
      },
      auditCounts: () =>
        withAdmin(audit, CENTRAL, async (c) => {
          const result = await c.query<{ event: number; change: number }>(
            'select (select count(*) from audit_event where id > $1::bigint)::int as event, (select count(*) from audit_change where id > $2::bigint)::int as change',
            [watermark.event, watermark.change],
          );
          const row = result.rows[0];
          if (row === undefined) throw new Error('no counts');
          return row;
        }),
      auditEvents: (action) =>
        withAdmin(audit, CENTRAL, async (c) => {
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
      auditChanges: (table) =>
        withAdmin(audit, CENTRAL, async (c) => {
          const result =
            table === undefined
              ? await c.query<Row>('select * from audit_change where id > $1::bigint order by id', [
                  watermark.change,
                ])
              : await c.query<Row>(
                  'select * from audit_change where id > $1::bigint and table_name = $2 order by id',
                  [watermark.change, table],
                );
          return result.rows;
        }),
      central: (fn) => withAdmin(audit, CENTRAL, fn),
      async asMigrator(fn) {
        const c = await audit.as(MIGRATOR.user, MIGRATOR.password, CENTRAL);
        try {
          await c.query('begin');
          await c.query(
            "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
          );
          const result = await fn(c);
          await c.query('commit');
          return result;
        } catch (error) {
          await c.query('rollback').catch(ignore);
          throw error;
        } finally {
          await c.end();
        }
      },
      async stopRedis() {
        redisStopped = true;
        await ownRedis.stopServer();
      },
      async keys(pattern) {
        return (await client.keys(pattern)).sort();
      },
      dump: () => dumpRedis(client),
    };
    world = w;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    if (redisStopped && own !== undefined) {
      redisStopped = false;
      await own.startServer();
    }
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the staff world runs only in a test');
    return world;
  };
}
