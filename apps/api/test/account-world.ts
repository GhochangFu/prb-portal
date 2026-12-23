// The world of the account tests of the candidate group (R1-06): an own Redis for each test file
// (FLUSHALL before each test), a PostgreSQL in state A for each test file (no account and a new
// registration sequence before each test), the settings S1 with new keys for each test, a fake
// clock at T0, apps of the candidate group C and of the admin group M (apps/api), apps of the OTP
// service O (otp/app of apps/otp, planner decision P4) on the same Redis and BullMQ prefix, and
// the notification worker W of @prb/notify with the fake adapters FS and FE. With the option
// queueRedis 'own' (R1-39), the queues of C, O and W are on a second own Redis (REDIS_QUEUE_URL).
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication, Type } from '@nestjs/common';
import {
  createAccountRecipientDirectory,
  hashPassword,
  insertAccount,
  type Argon2Params,
  type CandidateAccount,
} from '@prb/accounts';
import { withAudit } from '@prb/audit';
import { DEVICE_COOKIE, loadBotCheckConfig } from '@prb/bot-check';
import {
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotifier,
  createOtpService,
  decryptJobPayload,
  loadNotifyConfig,
  loadOtpConfig,
  normalizeRecipient,
  openNotificationQueue,
  startNotificationWorker,
  type Channel,
  type JobPayload,
  type NotifyLogger,
  type OtpService,
  type Purpose,
} from '@prb/notify';
import {
  startTelemetry,
  type StartTelemetryOptions,
  type Telemetry,
  type TelemetryMemory,
} from '@prb/telemetry';
import { startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import {
  accountTestEnv,
  dumpRedis,
  notifyTestEnv,
  adminTestEnv,
  startOwnRedis,
  testPassword,
  type OwnRedis,
} from '@prb/testing';
import { Redis } from 'ioredis';
import type { Kysely } from 'kysely';
import { createApp as createOtpApp } from 'otp/app';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import type { AccountRuntime, PasswordHasher } from '../src/account/account.runtime.js';
import { SESSION_COOKIE } from '../src/account/session/session.store.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { createApp, type AccountAppOptions } from '../src/app.factory.js';
import { loadApiConfig } from '../src/config.js';
import { LogCapture, UUID_V4 } from './helpers.js';

// The values of the conventions of the test-case file.
export const T0 = Date.parse('2026-12-08T10:00:00.000Z');
export const IPA = '203.0.113.7';
export const IPB = '203.0.113.8';
export const IPC = '198.51.100.9';
export const UA = 'prb-test/1.0';
export const ORIGIN = 'https://portal.prb.example.test';
export const ACC = '{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}';
// The test passwords: new for each test process (no password text in the repository).
export const P1 = testPassword('candidate');
export const P2 = testPassword('candidate');
export const P3 = testPassword('candidate');
export const P4 = testPassword('candidate');
// The Argon2id settings of design 16.1 (the defaults of the settings).
export const ARGON2: Argon2Params = { memoryKib: 19456, timeCost: 2, parallelism: 1 };

export interface AccountInput {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  password: string;
  argon2?: Argon2Params;
}

export const A1: AccountInput = {
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '9876500001',
  email: 'ananya@example.test',
  password: P1,
};
export const A2: AccountInput = {
  name: 'SK. RAHAMAN',
  dateOfBirth: '1999-01-31',
  mobile: '9876500002',
  email: 'rahaman@example.test',
  password: P2,
};

// The name of the session cookie (TC-R1-06-110).
export { SESSION_COOKIE };

// The routes of the candidate group.
export const SESSION = '/candidate/v1/session';
export const SESSION_EXTEND = '/candidate/v1/session/extend';
export const ACCOUNT = '/candidate/v1/account';
export const CHALLENGE = '/candidate/v1/bot-check/challenge';
export const OTP_REQUEST = '/candidate/v1/otp/request';
export const OTP_VERIFY = '/candidate/v1/otp/verify';

// The 6 digits of an OTP code in a message. account-flows.ts exports it to the tests.
export const CODE_PATTERN = /\b([0-9]{6})\b/;

// The Set-Cookie of a new device of the bot check.
export const DEVICE_SET_COOKIE = new RegExp(
  `^${DEVICE_COOKIE}=([A-Za-z0-9_-]{43}); Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000$`,
);

// The Set-Cookie of a new session.
export const SESSION_SET_COOKIE =
  /^__Host-prb_session=([A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict$/;

export type FakeSms = ReturnType<typeof createFakeSmsAdapter>;
export type MemoryEmail = ReturnType<typeof createMemoryEmailAdapter>;
export type Server = Parameters<typeof request>[0];
export type Row = Record<string, unknown>;

export interface ApiApp {
  app: INestApplication;
  server: Server;
  logs: LogCapture;
  // Each request has X-Forwarded-For (default IPA), User-Agent prb-test/1.0, and the header Origin
  // https://portal.prb.example.test (origin: null sends no Origin).
  send(
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    options?: { body?: unknown; cookie?: string; ip?: string; origin?: string | null },
  ): Promise<request.Response>;
}

// An app of the OTP service O. Its send has the same headers as the send of ApiApp.
export type OtpApp = ApiApp;

export interface LogLine {
  level: 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string;
}

// The logger of W. It keeps each call.
export interface LogRecorder extends NotifyLogger {
  lines: LogLine[];
  text(): string;
}

// The service names of the memory handles of the world (R1-40).
export type ServiceName = StartTelemetryOptions['serviceName'];

// The settings of a handle with no exporter: the memory option of startTelemetry replaces it.
export const TELEMETRY_OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;

export interface AccountWorld {
  env: Record<string, string>; // S1
  // The end of this world and the start of a new world, as between 2 tests (the same steps as
  // afterEach and beforeEach). After it, the caller uses the world of the getter again: this
  // object is ended. For a test with more than 1 run, each run in a new world (R1-72 owner answer
  // Q7 of 2026-12-22).
  reset(): Promise<void>;
  // The memory of the option telemetry (R1-40), or null without it.
  memory: TelemetryMemory | null;
  // The memory handle of the service on the memory, made at the first call (each later call of
  // the file gives the same handle). undefined without the option telemetry. The world clears the
  // memory before each test and shuts the handles down after the last test of the file.
  handle(service: ServiceName): Telemetry | undefined;
  pg: AuditWorld; // startAuditWorld() with stateA()
  redis: Redis; // a client of the Redis of REDIS_URL (ra)
  queueRedis: Redis; // a client of the Redis of the queues (rq); the same client as redis with 'same'
  ra: OwnRedis; // the Redis of REDIS_URL
  rq: OwnRedis; // the Redis of the queues: a second own Redis with 'own', else ra
  redisUrl: string; // the URL of the own Redis of REDIS_URL (ra) of the test file
  fs: FakeSms;
  fe: MemoryEmail;
  queuePrefix: string; // the BullMQ prefix of C, O and W in this test
  workerLog: LogRecorder;
  at(seconds: number): void;
  now(): Date;
  configure(changes: Record<string, string>): void; // for the next apps
  c(options?: {
    hasher?: AccountAppOptions['hasher'];
    modules?: Type[];
    nodeEnv?: 'development' | 'test';
    // false: no telemetry handle, also with the option telemetry of the world. A handle: this
    // handle in place of the memory handle (R1-40).
    telemetry?: false | Telemetry;
  }): Promise<ApiApp>;
  // The admin group. telemetry: this handle in place of the memory handle (R1-40).
  m(modules?: Type[], options?: { telemetry?: Telemetry }): Promise<ApiApp>;
  // createApp of 'otp/app' with the real directory (world.pg.otpDirUrl). telemetry: as in m.
  o(options?: { telemetry?: Telemetry }): Promise<OtpApp>;
  startW(): Promise<void>;
  idle(): Promise<void>; // startNotificationWorker of @prb/notify
  jobPayloads(): Promise<JobPayload[]>; // the decrypted payloads of the jobs of this test
  // Default: request and verify on O from IPC, the code from FS or FE. direct: requestOtp and
  // verifyOtp of an OTP service on the same Redis (no bot-check counter changes).
  tok(
    purpose: Purpose,
    channel: Channel,
    recipient: string,
    options?: { direct?: boolean },
  ): Promise<string>;
  otpService(): OtpService; // the service of `direct`
  seedAccount(input: AccountInput): Promise<CandidateAccount>;
  seedA1(): Promise<CandidateAccount>;
  seedA2(): Promise<CandidateAccount>;
  login(app: ApiApp, mobile: string, password: string, ip?: string): Promise<string>; // the Cookie header text
  // The audit helpers see only the rows of the running test. The audit log is append-only, so the
  // rows of earlier tests of the file stay in audit_event and audit_change; before each test the
  // world records the highest id of each table (a watermark), and these helpers give only the rows
  // with a higher id (the ids come from a sequence and only grow).
  auditCounts(): Promise<{ event: number; change: number }>;
  auditEvents(action?: string): Promise<Row[]>; // ordered by id
  auditChanges(table?: string): Promise<Row[]>; // ordered by id
  central<T>(fn: (client: pg.Client) => Promise<T>): Promise<T>;
  dump(): Promise<string>;
  keys(pattern: string): Promise<string[]>;
  // The Redis key of the session of a token: sess:<hex HMAC-SHA256 of session:<token>>.
  sessionKey(token: string): string;
}

const CENTRAL = 'prb_central';

// The log level of O: the LOG_LEVEL of the world environment, default info.
function otpLogLevel(level: string | undefined): 'debug' | 'info' {
  return level === 'debug' ? 'debug' : 'info';
}
const WAIT_STEP_MS = 50;
const WAIT_LIMIT_MS = 30_000;

function ignore(): void {
  // The errors of a closed Redis connection. The client connects again or is closed.
}

async function until(check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 30 s');
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

function logRecorder(): LogRecorder {
  const lines: LogLine[] = [];
  const keep = (level: LogLine['level']) => (fields: object, message: string) => {
    lines.push({ level, fields: { ...(fields as Record<string, unknown>) }, message });
  };
  return {
    lines,
    info: keep('info'),
    warn: keep('warn'),
    error: keep('error'),
    text: () => JSON.stringify(lines),
  };
}

// Waits until the Redis client of the account runtime of C is ready and has answered the commands
// of its start. The queue of C sends INFO when the client is ready; the PING goes after it on the
// same connection, so its answer comes after the answer of INFO. Without this wait, a test that
// blocks the event loop (an in-process solve of a challenge) for more than the command timeout
// (2 s) while that INFO is in flight makes the start of the queue fail, and each later enqueue of
// C fails too. The meta hash of the queue is no proof: another app with the same prefix (O) can
// make it.
// R1-39: the queue has its own client (queueRedis), so the wait is for that client too.
async function runtimeIdle(app: INestApplication): Promise<void> {
  const runtime = app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
  for (const client of [runtime.redis, runtime.queueRedis]) {
    await until(() => Promise.resolve(client.status === 'ready'));
    await client.ping();
  }
}

// The send function of an app (see ApiApp.send).
function sender(server: Server): ApiApp['send'] {
  return (method, path, options = {}) => {
    let call = request(server)
      [method](path)
      .set('X-Forwarded-For', options.ip ?? IPA)
      .set('User-Agent', UA);
    if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
    const origin = options.origin === undefined ? ORIGIN : options.origin;
    if (origin !== null) call = call.set('Origin', origin);
    return options.body === undefined ? call : call.send(options.body as object);
  };
}

// The values of the header Set-Cookie of an answer (an empty list when it has none).
export function setCookiesOf(res: request.Response): string[] {
  const value = res.headers['set-cookie'] as unknown;
  if (typeof value === 'string') return [value];
  return Array.isArray(value) ? (value as string[]) : [];
}

// The session cookies of the header Set-Cookie of an answer. A login can also set the device
// cookie of the bot check (a new device).
export function sessionCookiesOf(res: request.Response): string[] {
  return setCookiesOf(res).filter((text) => text.startsWith(`${SESSION_COOKIE}=`));
}

// The token of the session cookie of an answer. The answer must set exactly 1 session cookie.
export function sessionTokenOf(res: request.Response): string {
  const matches = setCookiesOf(res)
    .map((text) => SESSION_SET_COOKIE.exec(text))
    .filter((match) => match !== null);
  expect(matches).toHaveLength(1);
  const token = matches[0]?.[1];
  if (token === undefined) throw new Error('no session cookie');
  return token;
}

// The log lines of an app as objects.
export function records(app: { logs: LogCapture }): Record<string, unknown>[] {
  return app.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

// The log lines of an app with the event.
export function eventsOf(app: { logs: LogCapture }, event: string): Record<string, unknown>[] {
  return records(app).filter((line) => line.event === event);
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

// A hasher that counts the calls of hash and verify.
export function countingHasher(calls: { hash: number; verify: number }) {
  return (inner: PasswordHasher): PasswordHasher => ({
    hash(password) {
      calls.hash += 1;
      return inner.hash(password);
    },
    verify(stored, password) {
      calls.verify += 1;
      return inner.verify(stored, password);
    },
    needsRehash: (stored) => inner.needsRehash(stored),
    dummyHash: inner.dummyHash,
  });
}

// The session keys and the session sets of Redis (sess:*), without the generation keys
// sess:gen:<h> (owner review 2 M4): a generation is not a session, and it stays after the end of
// all sessions of an account.
export async function sessionKeys(w: AccountWorld): Promise<string[]> {
  return (await w.keys('sess:*')).filter((key) => !key.startsWith('sess:gen:'));
}

// A random value of the form of a session token (43 characters of base64url).
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

// Registers the hooks of the test file. With realClock, the apps and W use the real time and at()
// has no effect. Before each test there is no account and Redis is empty, so each test can run
// alone. The returned function gives the world of the running test. beforeTest runs before each
// test after the reset of the accounts and before the watermark of the audit helpers (a world that
// wraps this world puts its seed rows there). queueRedis (R1-39): 'same' (default) puts the queues
// on the 1 own Redis, as before; 'own' starts a second own Redis for the queues (FLUSHALL before
// each test too) and gives its URL as REDIS_QUEUE_URL to C, O and W.
export function useAccountWorld(
  options: {
    realClock?: boolean;
    beforeTest?: (pg: AuditWorld) => Promise<void>;
    drives?: string[]; // more drives of state A (in drive_database, state ready)
    queueRedis?: 'own' | 'same';
    // R1-40: C, M and O each get a memory handle on this memory (prb-api-candidate,
    // prb-api-admin, prb-otp).
    telemetry?: { memory: TelemetryMemory };
  } = {},
): () => AccountWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let ownQueue: OwnRedis | undefined;
  let queueAdmin: Redis | undefined;
  let pgWorld: AuditWorld | undefined;
  let db: Kysely<unknown> | undefined;
  let world: AccountWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];
  // The memory handles of the option telemetry: made at the first call, shut down after the last
  // test of the file (a reader of a shut handle can no longer give its points to the memory).
  const handles = new Map<ServiceName, Telemetry>();
  const memory = options.telemetry?.memory ?? null;
  const handle = (name: ServiceName): Telemetry | undefined => {
    if (memory === null) return undefined;
    let made = handles.get(name);
    if (made === undefined) {
      made = startTelemetry(TELEMETRY_OFF, { serviceName: name, exporter: 'memory', memory });
      handles.set(name, made);
    }
    return made;
  };

  beforeAll(async () => {
    const [redis, audit, queueRedis] = await Promise.all([
      startOwnRedis(),
      startAuditWorld(),
      options.queueRedis === 'own' ? startOwnRedis() : Promise.resolve(undefined),
    ]);
    own = redis;
    admin = new Redis(own.url);
    admin.on('error', ignore);
    if (queueRedis !== undefined) {
      ownQueue = queueRedis;
      queueAdmin = new Redis(queueRedis.url);
      queueAdmin.on('error', ignore);
    }
    pgWorld = audit;
    await audit.stateA(...(options.drives ?? []));
    db = audit.appDb(CENTRAL);
  });

  afterAll(async () => {
    for (const made of handles.values()) await made.shutdown();
    admin?.disconnect();
    queueAdmin?.disconnect();
    await own?.stop();
    await ownQueue?.stop();
    await pgWorld?.stop();
  });

  async function start(): Promise<void> {
    if (own === undefined || admin === undefined || pgWorld === undefined || db === undefined) {
      throw new Error('the account world did not start');
    }
    const ownRedis = own;
    const client = admin;
    const queueRedis = ownQueue ?? ownRedis;
    const queueClient = queueAdmin ?? client;
    const audit = pgWorld;
    const appDb = db;
    await client.flushall();
    if (queueClient !== client) await queueClient.flushall();
    // Each test starts with no span and no point in the memory.
    memory?.clear();
    // No account and a new registration sequence: the first account is WBPRB26R0000001. The rows
    // go without a trigger (a test reset, not a change of the portal).
    await audit.guardOff(CENTRAL, async (c) => {
      // The profile rows refer to the accounts (R1-12).
      await c.query('delete from public.candidate_profile');
      await c.query('delete from public.candidate_account');
      await c.query('alter sequence public.candidate_registration_no_seq restart with 1');
    });
    if (options.beforeTest !== undefined) await options.beforeTest(audit);
    // The watermark of the audit helpers: the highest id of each audit table before the test.
    const watermark = await withAdmin(audit, CENTRAL, async (c) => {
      const result = await c.query<{ event: string; change: string }>(
        'select (select coalesce(max(id), 0) from audit_event)::text as event, (select coalesce(max(id), 0) from audit_change)::text as change',
      );
      const row = result.rows[0];
      if (row === undefined) throw new Error('no watermark');
      return row;
    });

    const queuePrefix = `test-${randomUUID()}`;
    const queueConnection = new Redis(queueRedis.url, { maxRetriesPerRequest: null });
    queueConnection.on('error', ignore);
    const queue = openNotificationQueue({ connection: queueConnection, prefix: queuePrefix });
    closers.push(
      () => queue.close(),
      () => queueConnection.quit(),
    );
    let current = T0;
    const now = options.realClock === true ? () => new Date() : () => new Date(current);
    const fs = createFakeSmsAdapter();
    const fe = createMemoryEmailAdapter();
    const workerLog = logRecorder();
    let workerStarted = false;
    let otpApp: OtpApp | undefined;
    let service: OtpService | undefined;
    const telemetryOf = (name: ServiceName): { telemetry?: Telemetry } => {
      const made = handle(name);
      return made === undefined ? {} : { telemetry: made };
    };

    // Waits until the queue of the prefix has its meta hash: a Redis dump of a test is made after
    // it.
    const queueReady = () =>
      until(async () => (await queueClient.exists(`${queuePrefix}:notification:meta`)) === 1);

    const apiEnv = (group: 'candidate' | 'admin', nodeEnv: string): Record<string, string> => ({
      ...w.env,
      NODE_ENV: nodeEnv,
      API_GROUP: group,
      PORT: '3000',
      // R1-117: each group has its own login.
      CENTRAL_DATABASE_URL: group === 'admin' ? audit.adminGroupUrl : audit.appUrl,
      REDIS_URL: ownRedis.url,
      ...(queueRedis === ownRedis ? {} : { REDIS_QUEUE_URL: queueRedis.url }),
      // configure({ LOG_LEVEL }) changes the level of C, M and O (R1-40), and configure({
      // TRUST_PROXY_HOPS }) the hops of C and M (R1-46).
      LOG_LEVEL: w.env.LOG_LEVEL ?? 'info',
      TRUST_PROXY_HOPS: w.env.TRUST_PROXY_HOPS ?? '1',
      ...(group === 'admin' ? adminTestEnv() : {}),
    });

    const started = async (
      app: INestApplication,
      logs: LogCapture,
      withQueue: boolean,
    ): Promise<ApiApp> => {
      await app.init();
      closers.unshift(() => app.close());
      if (withQueue) await queueReady();
      const server = app.getHttpServer() as Server;
      return { app, server, logs, send: sender(server) };
    };

    // The code of the newest message to the recipient after the first `before` messages.
    const codeAfter = (channel: Channel, normal: string, before: number): string => {
      const sent: { to: string; text: string }[] = channel === 'sms' ? fs.sent : fe.sent;
      const to = channel === 'sms' ? `+91${normal}` : normal;
      const message = sent
        .slice(before)
        .filter((m) => m.to === to)
        .at(-1);
      const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
      if (code === undefined) throw new Error('no OTP message for the recipient');
      return code;
    };

    const w: AccountWorld = {
      env: {
        ...notifyTestEnv(),
        ...accountTestEnv(),
        OTP_TTL_SECONDS: '600',
        NODE_ENV: 'test',
        TRUST_PROXY_HOPS: '1',
      },
      memory,
      handle,
      pg: audit,
      redis: client,
      redisUrl: ownRedis.url,
      queueRedis: queueClient,
      ra: ownRedis,
      rq: queueRedis,
      fs,
      fe,
      queuePrefix,
      workerLog,
      at(seconds) {
        current = T0 + seconds * 1000;
      },
      now,
      configure(changes) {
        w.env = { ...w.env, ...changes };
      },
      async c(appOptions = {}) {
        const config = loadApiConfig(apiEnv('candidate', appOptions.nodeEnv ?? 'test'));
        const logs = new LogCapture();
        const app = await createApp(config, {
          logStream: logs,
          ...(appOptions.telemetry === false
            ? {}
            : appOptions.telemetry === undefined
              ? telemetryOf('prb-api-candidate')
              : { telemetry: appOptions.telemetry }),
          ...(appOptions.modules === undefined ? {} : { modules: appOptions.modules }),
          account: {
            now,
            queuePrefix,
            ...(appOptions.hasher === undefined ? {} : { hasher: appOptions.hasher }),
          },
        });
        const api = await started(app, logs, true);
        await runtimeIdle(app);
        return api;
      },
      async m(modules, mOptions = {}) {
        const config = loadApiConfig(apiEnv('admin', 'test'));
        const logs = new LogCapture();
        const app = await createApp(config, {
          logStream: logs,
          ...(mOptions.telemetry === undefined
            ? telemetryOf('prb-api-admin')
            : { telemetry: mOptions.telemetry }),
          ...(modules === undefined ? {} : { modules }),
        });
        return started(app, logs, false);
      },
      async o(oOptions = {}) {
        const env = { ...w.env, NODE_ENV: 'test' };
        const logs = new LogCapture();
        const app = await createOtpApp(
          {
            nodeEnv: 'test',
            port: 3001,
            redisUrl: ownRedis.url,
            redisQueueUrl: queueRedis.url,
            directoryDatabaseUrl: audit.otpDirUrl,
            logLevel: otpLogLevel(w.env.LOG_LEVEL),
            trustProxyHops: 1,
            portalOrigin: ORIGIN,
            otp: loadOtpConfig(env),
            botCheck: loadBotCheckConfig(env),
            telemetry: TELEMETRY_OFF,
          },
          {
            logStream: logs,
            ...(oOptions.telemetry === undefined
              ? telemetryOf('prb-otp')
              : { telemetry: oOptions.telemetry }),
            otp: { now, queuePrefix },
          },
        );
        return started(app, logs, true);
      },
      async startW() {
        if (workerStarted) return;
        workerStarted = true;
        const workerConnection = new Redis(queueRedis.url, { maxRetriesPerRequest: null });
        workerConnection.on('error', ignore);
        const worker = await startNotificationWorker({
          connection: workerConnection,
          prefix: queuePrefix,
          centralDatabaseUrl: audit.appUrl,
          config: loadNotifyConfig({ ...w.env, NODE_ENV: 'test' }),
          logger: workerLog,
          sms: fs,
          email: fe,
          now,
        });
        // W closes before the apps, the queue and the connections.
        closers.unshift(
          () => worker.close(),
          () => workerConnection.quit(),
        );
      },
      idle: () =>
        until(async () => {
          const counts = await queue.getJobCounts('wait', 'active', 'delayed', 'prioritized');
          return Object.values(counts).every((count) => count === 0);
        }),
      async jobPayloads() {
        const key = Buffer.from(w.env.NOTIFY_JOB_KEY ?? '', 'base64');
        const jobs = await queue.getJobs();
        return jobs.map((job) => decryptJobPayload(key, String(job.id), job.data as unknown));
      },
      otpService() {
        if (service !== undefined) return service;
        const config = loadOtpConfig({ ...w.env, NODE_ENV: 'test' });
        const directory = createAccountRecipientDirectory({ url: audit.otpDirUrl });
        closers.push(() => directory.close());
        service = createOtpService({
          redis: client,
          config,
          notifier: createNotifier({
            queue,
            jobKey: config.notifyJobKey,
            attempts: config.attempts,
            backoffMs: config.backoffMs,
            now,
          }),
          directory,
          now,
        });
        return service;
      },
      async tok(purpose, channel, recipient, tokOptions = {}) {
        const normal = normalizeRecipient(channel, recipient);
        // The worker sends the jobs in parallel. First it sends the jobs of the earlier requests, so
        // that a late message with an old code is not the newest message.
        await w.startW();
        await w.idle();
        const before = (channel === 'sms' ? fs.sent : fe.sent).length;
        const target = { purpose, channel, recipient };
        if (tokOptions.direct === true) {
          const result = await w.otpService().requestOtp({ ...target, ip: IPC });
          expect(result.status).toBe('accepted');
          await w.idle();
          const code = codeAfter(channel, normal, before);
          const verified = await w.otpService().verifyOtp({ ...target, code, ip: IPC });
          if (!('verified' in verified) || !verified.verified) throw new Error('no verify');
          return verified.verificationToken;
        }
        otpApp ??= await w.o();
        const requested = await otpApp.send('post', OTP_REQUEST, { body: target, ip: IPC });
        expect(requested.text).toBe(ACC);
        await w.idle();
        const code = codeAfter(channel, normal, before);
        const verified = await otpApp.send('post', OTP_VERIFY, {
          body: { ...target, code },
          ip: IPC,
        });
        expect(verified.status).toBe(200);
        return (verified.body as { verificationToken: string }).verificationToken;
      },
      async seedAccount(input) {
        const passwordHash = await hashPassword(input.password, input.argon2 ?? ARGON2);
        return withAudit(
          appDb,
          {
            actorId: null,
            actorRole: 'system',
            action: 'test.seed',
            objectType: 'candidate_account',
            ip: null,
          },
          (trx) =>
            insertAccount(trx, {
              name: input.name,
              dateOfBirth: input.dateOfBirth,
              mobile: input.mobile,
              email: input.email,
              passwordHash,
              now: now(),
            }),
        );
      },
      seedA1: () => w.seedAccount(A1),
      seedA2: () => w.seedAccount(A2),
      async login(app, mobile, password, ip = IPA) {
        const res = await app.send('post', SESSION, { body: { login: mobile, password }, ip });
        expect(res.status).toBe(200);
        return `${SESSION_COOKIE}=${sessionTokenOf(res)}`;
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
      dump: () => dumpRedis(client),
      async keys(pattern) {
        return (await client.keys(pattern)).sort();
      },
      sessionKey: (token) =>
        `sess:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
          .update(`session:${token}`)
          .digest('hex')}`,
      async reset() {
        await end();
        await start();
      },
    };
    world = w;
  }

  async function end(): Promise<void> {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  }

  beforeEach(start);
  afterEach(end);

  return () => {
    if (world === undefined) throw new Error('the account world runs only in a test');
    return world;
  };
}
