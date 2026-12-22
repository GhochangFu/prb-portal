// The world of the OTP route tests: an own Redis for each test file (FLUSHALL before each test),
// a PostgreSQL in state A for a test file that needs it, the settings S0 and the bot-check
// settings of S1 with new keys, a fake clock at T0, the directory D, apps of the OTP service O
// (apps/otp, owner decision O1) on that Redis with a new BullMQ prefix for each test, and the
// notification worker W of @prb/notify with the fake adapters FS and FE (item plan P2, P3, P6).
// With the directory D, O uses no PostgreSQL. With the real directory (R1-06), O reads the
// directory with the login prb_otp_dir.
import { createHmac, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { loadBotCheckConfig } from '@prb/bot-check';
import {
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  decryptJobPayload,
  ipLimitKey,
  loadNotifyConfig,
  loadOtpConfig,
  normalizeRecipient,
  openNotificationQueue,
  otpStateKey,
  recipientHash,
  startNotificationWorker,
} from '@prb/notify';
import type {
  Channel,
  JobPayload,
  NotifyLogger,
  OtpConfig,
  Purpose,
  RecipientDirectory,
  TemplateRegistry,
} from '@prb/notify';
import type { Telemetry } from '@prb/telemetry';
import { seedCandidateAccount, startAuditWorld, withAdmin } from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { accountTestEnv, dumpRedis, notifyTestEnv, startOwnRedis } from '@prb/testing';
import type { AccountTestEnv, NotifyTestEnv, OwnRedis } from '@prb/testing';
import type { Job, Queue } from 'bullmq';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { createApp } from '../src/app.factory.js';
import type { OtpAppConfig } from '../src/config.js';
import { LogCapture, ORIGIN, testConfig, UUID_V4 } from './helpers.js';

export const T0 = Date.parse('2026-12-07T10:00:00.000Z');
// T0 of R1-06 (pre-flight ruling M9). The R1-06 test files give it as the option t0.
export const T0_R106 = Date.parse('2026-12-08T10:00:00.000Z');
export const IPA = '203.0.113.7';
export const IPB = '203.0.113.8';
// The body of an accepted request with the default settings.
export const ACC = '{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}';
export const REQUEST = '/candidate/v1/otp/request';
export const VERIFY = '/candidate/v1/otp/verify';
export const CHALLENGE = '/candidate/v1/bot-check/challenge';

// The form of a key name of the IP limit (R1-71): the kind, the keyed hash and the window.
export const KEYRE = /^otp:ip:(req|verify):[0-9a-f]{64}:\d+$/;
// The texts of an IP address in clear that no key name and no value can have (R1-71).
export const CLEAR = ['203.0.113.7', '203.0.113.8', '198.51.100.', '2001:db8', '::/64', '::ffff:'];

export function expectNoClear(text: string): void {
  for (const value of CLEAR) expect(text).not.toContain(value);
}

// The expected key name of the IP limit: the hash H(k, x) of the IP limit key x, computed here
// with createHmac (not with the code under test).
export function ipCounterKey(
  hmacKey: string,
  kind: 'req' | 'verify',
  ip: string,
  window: number,
): string {
  const hash = createHmac('sha256', hmacKey)
    .update(`ip:${ipLimitKey(ip)}`)
    .digest('hex');
  return `otp:ip:${kind}:${hash}:${String(window)}`;
}

// 202 with the body text ACC (or the text of other settings).
export function expectAccepted(res: request.Response, text = ACC): void {
  expect({ status: res.status, text: res.text }).toEqual({ status: 202, text });
}

// 429 with Retry-After and a body with exactly the keys error and requestId.
export function expectLimited(res: request.Response, retryAfter: number): void {
  expect(res.status).toBe(429);
  expect(res.headers['retry-after']).toBe(String(retryAfter));
  expect(res.body).toStrictEqual({
    error: 'too_many_requests',
    requestId: res.headers['x-request-id'],
  });
  expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
}

// An error answer with the status and the code, and a body with exactly error and requestId.
export function expectError(res: request.Response, status: number, error: string): void {
  expect(res.status).toBe(status);
  expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
  expect((res.body as { requestId: string }).requestId).toMatch(UUID_V4);
}

// INV: 422 with a body equal to { error: 'otp_invalid', requestId }.
export function expectInvalid(res: request.Response): void {
  expectError(res, 422, 'otp_invalid');
}

export type FakeSms = ReturnType<typeof createFakeSmsAdapter>;
export type MemoryEmail = ReturnType<typeof createMemoryEmailAdapter>;
export type Server = Parameters<typeof request>[0];

// The directory D: accounts for 9876500001 and known@example.test. A test can add an account.
export interface Directory extends RecipientDirectory {
  add(channel: Channel, recipient: string): void;
}

function directoryD(): Directory {
  const accounts = new Set(['sms:9876500001', 'email:known@example.test']);
  return {
    hasAccount(input) {
      return Promise.resolve(accounts.has(`${input.channel}:${input.recipient}`));
    },
    add(channel, recipient) {
      accounts.add(`${channel}:${recipient}`);
    },
  };
}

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

export type Row = Record<string, unknown>;

export interface AuditCounts {
  event: number;
  change: number;
  log: number;
}

export interface AppChanges {
  env?: Record<string, string>; // changes of S0 for this app
  trustProxyHops?: number; // default 1: X-Forwarded-For of the test is the client address
  templates?: TemplateRegistry;
  logLevel?: OtpAppConfig['logLevel']; // default info
  // Settings of loadOtpAppConfig. The app uses their nodeEnv, logLevel, otp, botCheck and
  // directoryDatabaseUrl, with the Redis of the test. env is then not used.
  settings?: OtpAppConfig;
  // 'D' (default): the fixed directory D of R1-05. 'real': no directory option, so the app makes
  // the real directory of R1-06 with the URL of the settings, or with the login prb_otp_dir of the
  // PostgreSQL of the test file.
  directory?: 'real' | 'D';
  // The telemetry handle of the app (R1-40). Default: no handle.
  telemetry?: Telemetry;
}

export interface CandidateApp {
  app: INestApplication;
  server: Server;
  config: OtpConfig;
  logs: LogCapture;
  // POST with the JSON body, the header X-Forwarded-For: ip, the header Origin of the portal, and
  // the header Cookie when given.
  post(path: string, body: unknown, ip?: string, cookie?: string): Promise<request.Response>;
}

export interface OtpApiWorld {
  // K1 is env.OTP_HMAC_KEY, J1 is env.NOTIFY_JOB_KEY. The bot-check settings are of S1.
  env: NotifyTestEnv & AccountTestEnv & Record<string, string>;
  own: OwnRedis;
  redis: Redis; // a client of the test
  queue: Queue; // the queue `notification` with the prefix of the test
  prefix: string;
  directory: Directory;
  fs: FakeSms;
  fe: MemoryEmail;
  workerLog: LogRecorder;
  // Sets the clock of the apps and of W to T0 + seconds (not with realClock).
  at(seconds: number): void;
  now(): Date;
  // Changes S0 for the next apps and for W.
  configure(changes: Record<string, string>): void;
  // An app of the OTP service (createApp of apps/otp) on the Redis of the test, with the clock, D
  // and the prefix.
  candidate(changes?: AppChanges): Promise<CandidateApp>;
  // Starts W: startNotificationWorker on the same Redis and prefix with FS and FE.
  startW(): Promise<void>;
  // Waits until the queue has no waiting, active, delayed or prioritized job.
  idle(): Promise<void>;
  jobs(): Promise<Job[]>;
  payloadOf(job: Job): JobPayload;
  // The code of the job: variables.code of the decrypted payload.
  codeOf(job: Job): string;
  // Asks for an OTP for the next mobile number of its list, until the code is not in the avoid
  // list. Returns the number and the code.
  // Also returns the answer of the request.
  freshOtp(
    app: CandidateApp,
    avoid: string[],
    ip?: string,
  ): Promise<{ mobile: string; code: string; res: request.Response }>;
  // The job of the queue for the recipient (the normal form). Exactly 1 job must match.
  jobOf(recipient: string): Promise<Job>;
  // The Redis key of the OTP state of the recipient (any accepted form).
  stateKey(purpose: Purpose, channel: Channel, recipient: string): string;
  // The notification_log rows of the jobs of this test.
  logRows(): Promise<Row[]>;
  auditCounts(): Promise<AuditCounts>;
  central<T>(fn: (client: Awaited<ReturnType<AuditWorld['admin']>>) => Promise<T>): Promise<T>;
  dump(): Promise<string>;
  keys(pattern: string): Promise<string[]>;
  // The URL of the login prb_otp_dir on prb_central (only with postgres).
  otpDirUrl(): string;
  // An account in candidate_account (seedCandidateAccount of @prb/test-world, only with postgres).
  seed(input: {
    mobile: string;
    email: string;
    name?: string;
    dateOfBirth?: string;
  }): Promise<{ id: string; registrationNo: string }>;
  // Stops the PostgreSQL of the test file. Then no later test of the file can use it.
  stopPostgres(): Promise<void>;
}

const CENTRAL = 'prb_central';

// The row count of each table of the schema public of prb_central. The SQL is 1 fixed text:
// format('%I') quotes each table name.
export async function tableCounts(w: OtpApiWorld): Promise<Record<string, number>> {
  return w.central(async (c) => {
    const result = await c.query<{ name: string; n: number }>(
      "select table_name as name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text::int as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
    );
    return Object.fromEntries(result.rows.map((row) => [row.name, row.n]));
  });
}
const WAIT_STEP_MS = 50;
const WAIT_LIMIT_MS = 30_000;
const FRESH_MOBILES = Array.from({ length: 50 }, (_, i) => String(9876590000 + i));

function ignore(): void {
  // The errors of a stopped Redis server. The client connects again.
}

async function until(check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 30 s');
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

// Registers the hooks of the test file. With postgres, the file gets a PostgreSQL in state A, and
// W uses its login prb_app. With realClock, the apps and W use the real time and at() has no
// effect. t0 is the time of at(0) (default T0). The returned function gives the world of the
// running test.
export function useOtpApiWorld(
  options: { postgres?: boolean; realClock?: boolean; t0?: number } = {},
): () => OtpApiWorld {
  const t0 = options.t0 ?? T0;
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let pgWorld: AuditWorld | undefined;
  let pgStopped = false;
  let world: OtpApiWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    const [redis, audit] = await Promise.all([
      startOwnRedis(),
      options.postgres === true ? startAuditWorld() : Promise.resolve(undefined),
    ]);
    own = redis;
    admin = new Redis(own.url);
    // A test can stop the Redis server (TC-R1-05-17): the clients of the test then reconnect.
    admin.on('error', ignore);
    if (audit !== undefined) {
      pgWorld = audit;
      await audit.stateA();
    }
  });

  afterAll(async () => {
    admin?.disconnect();
    await own?.stop();
    if (!pgStopped) await pgWorld?.stop();
  });

  beforeEach(async () => {
    if (own === undefined || admin === undefined) throw new Error('no Redis');
    const ownRedis = own;
    const client = admin;
    const audit = pgWorld;
    await client.flushall();
    const prefix = `test-${randomUUID()}`;
    const queueConnection = new Redis(ownRedis.url, { maxRetriesPerRequest: null });
    queueConnection.on('error', ignore);
    const queue = openNotificationQueue({ connection: queueConnection, prefix });
    closers.push(
      () => queue.close(),
      () => queueConnection.quit(),
    );
    let current = t0;
    const now = options.realClock === true ? () => new Date() : () => new Date(current);
    const directory = directoryD();
    const fs = createFakeSmsAdapter();
    const fe = createMemoryEmailAdapter();
    const workerLog = logRecorder();

    const needPostgres = (): AuditWorld => {
      if (audit === undefined) throw new Error('this test file has no PostgreSQL world');
      return audit;
    };

    const w: OtpApiWorld = {
      env: { ...notifyTestEnv(), ...accountTestEnv() },
      own: ownRedis,
      redis: client,
      queue,
      prefix,
      directory,
      fs,
      fe,
      workerLog,
      at(seconds) {
        current = t0 + seconds * 1000;
      },
      now,
      configure(changes) {
        w.env = { ...w.env, ...changes };
      },
      async candidate(changes = {}) {
        const settings = changes.settings;
        const env = { NODE_ENV: 'test', ...w.env, ...changes.env };
        const config = settings?.otp ?? loadOtpConfig(env);
        const real = changes.directory === 'real';
        const base = testConfig(ownRedis.url);
        const directoryDatabaseUrl =
          settings?.directoryDatabaseUrl ??
          (real ? needPostgres().otpDirUrl : base.directoryDatabaseUrl);
        const logs = new LogCapture();
        const app = await createApp(
          {
            ...base,
            ...(settings === undefined
              ? {}
              : { nodeEnv: settings.nodeEnv, logLevel: settings.logLevel }),
            ...(changes.logLevel === undefined ? {} : { logLevel: changes.logLevel }),
            trustProxyHops: changes.trustProxyHops ?? 1,
            directoryDatabaseUrl,
            otp: config,
            botCheck: settings?.botCheck ?? loadBotCheckConfig(env),
          },
          {
            logStream: logs,
            ...(changes.telemetry === undefined ? {} : { telemetry: changes.telemetry }),
            otp: {
              now,
              ...(real ? {} : { directory }),
              queuePrefix: prefix,
              ...(changes.templates === undefined ? {} : { templates: changes.templates }),
            },
          },
        );
        await app.init();
        closers.unshift(() => app.close());
        // Each BullMQ Queue writes the meta hash of the queue after its start. A Redis dump of a
        // test is made after it.
        await until(async () => (await client.exists(`${prefix}:notification:meta`)) === 1);
        const server = app.getHttpServer() as Server;
        return {
          app,
          server,
          config,
          logs,
          post: (path, body, ip = IPA, cookie) => {
            const call = request(server)
              .post(path)
              .set('X-Forwarded-For', ip)
              .set('Origin', ORIGIN);
            if (cookie !== undefined) call.set('Cookie', cookie);
            return call.send(body as object);
          },
        };
      },
      async startW() {
        const workerConnection = new Redis(ownRedis.url, { maxRetriesPerRequest: null });
        const worker = await startNotificationWorker({
          connection: workerConnection,
          prefix,
          centralDatabaseUrl: needPostgres().appUrl,
          config: loadNotifyConfig({ NODE_ENV: 'test', ...w.env }),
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
      jobs: () => queue.getJobs(),
      payloadOf: (job) =>
        decryptJobPayload(
          Buffer.from(w.env.NOTIFY_JOB_KEY, 'base64'),
          String(job.id),
          job.data as unknown,
        ),
      codeOf(job) {
        const code = w.payloadOf(job).variables.code;
        if (code === undefined) throw new Error('the job has no code');
        return code;
      },
      async freshOtp(app, avoid, ip = IPA) {
        for (const mobile of FRESH_MOBILES) {
          const before = new Set((await queue.getJobs()).map((job) => String(job.id)));
          const res = await app.post(
            REQUEST,
            { purpose: 'registration', channel: 'sms', recipient: mobile },
            ip,
          );
          if (res.status !== 202) throw new Error(`the request gave ${String(res.status)}`);
          const job = (await queue.getJobs()).find((j) => !before.has(String(j.id)));
          if (job === undefined) throw new Error('the request added no job');
          const code = w.codeOf(job);
          if (!avoid.includes(code)) return { mobile, code, res };
        }
        throw new Error('no fresh OTP');
      },
      async jobOf(recipient) {
        const jobs = (await queue.getJobs()).filter(
          (job) => w.payloadOf(job).recipient === recipient,
        );
        const job = jobs[0];
        if (jobs.length !== 1 || job === undefined) {
          throw new Error(`${String(jobs.length)} jobs for the recipient`);
        }
        return job;
      },
      stateKey: (purpose, channel, recipient) =>
        otpStateKey(
          purpose,
          recipientHash(w.env.OTP_HMAC_KEY, channel, normalizeRecipient(channel, recipient)),
        ),
      // The rows of the jobs of this test. The rows of other tests of the file stay in the table.
      async logRows() {
        const ids = (await queue.getJobs()).map((job) => String(job.id));
        return withAdmin(needPostgres(), CENTRAL, async (c) => {
          const result = await c.query<Row>(
            'select * from notification_log where job_id = any($1::uuid[]) order by id',
            [ids],
          );
          return result.rows;
        });
      },
      auditCounts: () =>
        withAdmin(needPostgres(), CENTRAL, async (c) => {
          const result = await c.query<AuditCounts>(
            'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change, (select count(*) from notification_log)::int as log',
          );
          const row = result.rows[0];
          if (row === undefined) throw new Error('no counts');
          return row;
        }),
      central: (fn) => withAdmin(needPostgres(), CENTRAL, fn),
      dump: () => dumpRedis(client),
      async keys(pattern) {
        return (await client.keys(pattern)).sort();
      },
      otpDirUrl: () => needPostgres().otpDirUrl,
      seed: (input) => seedCandidateAccount(needPostgres(), input),
      async stopPostgres() {
        const pg = needPostgres();
        pgStopped = true;
        await pg.stop();
      },
    };
    world = w;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the OTP world runs only in a test');
    return world;
  };
}
