// A test support file (not a test): the world of the notification tests of the worker. It is the
// worker copy of packages/notify/test/support/worker-world.ts: an own Redis for each test file
// (FLUSHALL before each test), 1 PostgreSQL server in state A for each test file, the worker
// environment of summary-jobs.test.ts plus notifyTestEnv(), the fake clock of the service at T0,
// the OTP service and the notifier on a real BullMQ queue with a new prefix for each test, the fake
// SMS adapter FS, the memory email adapter FE and 1 log capture for all workers. W is startWorker
// (plan change P3).
import { randomUUID } from 'node:crypto';
import {
  TEMPLATES,
  createEmptyRecipientDirectory,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotifier,
  createOtpService,
  decryptJobPayload,
  openNotificationQueue,
} from '@prb/notify';
import type {
  EmailAdapter,
  JobPayload,
  Notifier,
  NotifyConfig,
  OtpService,
  SmsAdapter,
  TemplateRegistry,
} from '@prb/notify';
import { startAuditWorld, withAdmin } from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { dumpRedis, notifyTestEnv, startOwnRedis } from '@prb/testing';
import type { OwnRedis } from '@prb/testing';
import type { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import type { WorkerConfig } from '../src/config.js';
import { startWorker } from '../src/worker.js';
import type { WorkerOptions } from '../src/worker.js';
import { LogCapture } from './log-capture.js';
import type { LogLine } from './log-capture.js';

export const T0 = Date.parse('2026-12-07T10:00:00.000Z');
export const IPA = '203.0.113.7';

const CENTRAL = 'prb_central';
const WAIT_STEP_MS = 50;
const WAIT_LIMIT_MS = 30_000;

export type FakeSms = ReturnType<typeof createFakeSmsAdapter>;
export type MemoryEmail = ReturnType<typeof createMemoryEmailAdapter>;
export type LogRow = Record<string, unknown>;

export interface WorkerChanges {
  templates?: TemplateRegistry;
  // Default true: the option emailAdapter is FE. False: no option, so the worker uses the email
  // adapter of the settings (createAdapters).
  memoryEmail?: boolean;
  // The option emailAdapter. It wins over memoryEmail.
  emailAdapter?: EmailAdapter;
  // The option smsAdapter. Default: FS.
  smsAdapter?: SmsAdapter;
}

export interface NotifyWorld {
  env: Record<string, string>; // OTP_HMAC_KEY is K1, NOTIFY_JOB_KEY is J1
  config: WorkerConfig;
  prefix: string;
  redis: Redis; // the client of the service
  queue: Queue; // the queue `notification`
  service: OtpService;
  notifier: Notifier;
  fs: FakeSms;
  fe: MemoryEmail;
  log: LogCapture;
  // New settings (the worker environment with the changes) and a new notifier and service on the
  // same queue. The templates are also the templates of the notifier.
  configure(changes: Record<string, string>, templates?: TemplateRegistry): void;
  // The options of W: the prefix, no schedule, the log capture, the clock of the service, FS, FE.
  workerOptions(changes?: WorkerChanges): WorkerOptions;
  // Starts W: startWorker with the settings and the options of workerOptions.
  startW(changes?: WorkerChanges): Promise<void>;
  // Waits until the queue has no waiting, active, delayed or prioritized job.
  idle(): Promise<void>;
  // Waits until the check is true (each 50 ms, at most 30 s).
  until(check: () => boolean | Promise<boolean>): Promise<void>;
  // The log lines of 1 event.
  events(event: string): LogLine[];
  // The rows of notification_log that the test added (read as admin).
  logRows(): Promise<LogRow[]>;
  // The decrypted payloads of the jobs of the queue, by job ID.
  payloads(): Promise<Map<string, JobPayload>>;
  // The count of the rows of audit_event and of audit_change of prb_central (read as admin).
  auditCounts(): Promise<{ event: number; change: number }>;
  // All keys and values of the Redis as 1 text.
  dump(): Promise<string>;
}

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 30 s');
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

async function lastLogId(audit: AuditWorld): Promise<string> {
  return withAdmin(audit, CENTRAL, async (c) => {
    const result = await c.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from notification_log',
    );
    return result.rows[0]?.id ?? '0';
  });
}

async function auditCounts(audit: AuditWorld): Promise<{ event: number; change: number }> {
  return withAdmin(audit, CENTRAL, async (c) => {
    const result = await c.query<{ event: number; change: number }>(
      'select (select count(*)::int from audit_event) as event, (select count(*)::int from audit_change) as change',
    );
    const [row] = result.rows;
    if (row === undefined) throw new Error('no audit counts');
    return row;
  });
}

// The notify settings of a worker setting. The world always sets the 2 adapters, so they are not
// null.
function notifyOf(config: WorkerConfig): NotifyConfig {
  if (config.notify === null) throw new Error('the notify world needs the adapter settings');
  return config.notify;
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useNotifyWorld(): () => NotifyWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let pgWorld: AuditWorld | undefined;
  let world: NotifyWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    const [redis, audit] = await Promise.all([startOwnRedis(), startAuditWorld()]);
    own = redis;
    pgWorld = audit;
    admin = new Redis(own.url);
    await pgWorld.stateA();
  });

  afterAll(async () => {
    admin?.disconnect();
    await own?.stop();
    await pgWorld?.stop();
  });

  beforeEach(async () => {
    if (own === undefined || admin === undefined || pgWorld === undefined) {
      throw new Error('no Redis or no PostgreSQL');
    }
    const url = own.url;
    const adminRedis = admin;
    const audit = pgWorld;
    await adminRedis.flushall();
    const baseline = await lastLogId(audit);
    const prefix = `test-${randomUUID()}`;
    const redis = new Redis(url);
    const queueConnection = new Redis(url, { maxRetriesPerRequest: null });
    const queue = openNotificationQueue({ connection: queueConnection, prefix });
    closers.push(
      () => queue.close(),
      () => queueConnection.quit(),
      () => redis.quit(),
    );
    const now = () => new Date(T0);
    const fs = createFakeSmsAdapter();
    const fe = createMemoryEmailAdapter();
    const log = new LogCapture();

    // The worker environment of summary-jobs.test.ts plus notifyTestEnv(), with the changes.
    const settings = (changes: Record<string, string>, templates?: TemplateRegistry) => {
      const env: Record<string, string> = {
        NODE_ENV: 'test',
        API_GROUP: 'candidate',
        PORT: '3000',
        CENTRAL_DATABASE_URL: audit.appUrl,
        REDIS_URL: url,
        LOG_LEVEL: 'info',
        AUDIT_S3_BUCKET: 'prb-audit-test',
        AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
        AUDIT_RETENTION_DAYS: '3650',
        ...notifyTestEnv(),
        ...changes,
      };
      const config = loadWorkerConfig(env);
      const notify = notifyOf(config);
      const notifier = createNotifier({
        queue,
        jobKey: notify.notifyJobKey,
        attempts: notify.attempts,
        backoffMs: notify.backoffMs,
        templates: templates ?? TEMPLATES,
        now,
      });
      const service = createOtpService({
        redis,
        config: notify,
        notifier,
        directory: createEmptyRecipientDirectory(),
        now,
      });
      return { env, config, notifier, service };
    };

    const w: NotifyWorld = {
      ...settings({}),
      prefix,
      redis,
      queue,
      fs,
      fe,
      log,
      configure(changes, templates) {
        Object.assign(w, settings(changes, templates));
      },
      workerOptions(changes = {}) {
        const emailAdapter =
          changes.emailAdapter ?? (changes.memoryEmail === false ? undefined : fe);
        return {
          prefix,
          schedule: false,
          logStream: log,
          now,
          smsAdapter: changes.smsAdapter ?? fs,
          ...(emailAdapter === undefined ? {} : { emailAdapter }),
          ...(changes.templates === undefined ? {} : { templates: changes.templates }),
        };
      },
      async startW(changes = {}) {
        const worker = await startWorker(w.config, w.workerOptions(changes));
        // The worker closes before the queue and the connections.
        closers.unshift(() => worker.close());
      },
      idle: () =>
        until(async () => {
          const counts = await queue.getJobCounts('wait', 'active', 'delayed', 'prioritized');
          return Object.values(counts).every((count) => count === 0);
        }),
      until,
      events: (event) => log.parsed().filter((line) => line.event === event),
      logRows: () =>
        withAdmin(audit, CENTRAL, async (c) => {
          const result = await c.query<LogRow>(
            'select * from notification_log where id > $1::bigint order by id',
            [baseline],
          );
          return result.rows;
        }),
      async payloads() {
        const jobs = await queue.getJobs();
        const key = notifyOf(w.config).notifyJobKey;
        const result = new Map<string, JobPayload>();
        for (const job of jobs) {
          if (job.id !== undefined) result.set(job.id, decryptJobPayload(key, job.id, job.data));
        }
        return result;
      },
      auditCounts: () => auditCounts(audit),
      dump: () => dumpRedis(adminRedis),
    };
    world = w;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the notify world runs only in a test');
    return world;
  };
}

// --- Mailpit

export interface MailpitAddress {
  Name: string;
  Address: string;
}

export interface MailpitMessage {
  ID: string;
  From: MailpitAddress;
  To: MailpitAddress[];
  Subject: string;
  Text: string;
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (response.status !== 200) throw new Error(`Mailpit answered ${String(response.status)}`);
  return response.json();
}

// All messages of a Mailpit server (`/api/v1/messages` and `/api/v1/message/<id>`).
export async function mailpitMessages(apiUrl: string): Promise<MailpitMessage[]> {
  const list = (await getJson(`${apiUrl}/api/v1/messages`)) as { messages: { ID: string }[] };
  return Promise.all(
    list.messages.map(
      async (summary) =>
        (await getJson(`${apiUrl}/api/v1/message/${summary.ID}`)) as MailpitMessage,
    ),
  );
}

// Deletes all messages of a Mailpit server.
export async function clearMailpit(apiUrl: string): Promise<void> {
  const response = await fetch(`${apiUrl}/api/v1/messages`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status !== 200) throw new Error(`Mailpit answered ${String(response.status)}`);
}
