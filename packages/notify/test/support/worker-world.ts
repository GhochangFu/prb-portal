// The world of the notification worker tests: an own Redis for each test file (FLUSHALL before
// each test), 1 PostgreSQL server in state A for each test file, the settings S0 with new keys, the
// fake clock of the service at T0, the directory D, the OTP service, the notifier, a real BullMQ
// queue with a new prefix for each test, the fake adapters FS and FE, and a log recorder.
import { randomUUID } from 'node:crypto';
import { startAuditWorld, withAdmin } from '@prb/test-world';
import type { AuditWorld } from '@prb/test-world';
import { dumpRedis, notifyTestEnv, startOwnRedis } from '@prb/testing';
import type { NotifyTestEnv, OwnRedis } from '@prb/testing';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import {
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  createNotificationLogStore,
  createNotificationProcessor,
  createNotifier,
  createOtpService,
  loadNotifyConfig,
  openNotificationQueue,
  startNotificationWorker,
} from '../../src/index.js';
import type {
  EmailAdapter,
  NotificationJob,
  NotificationLogStore,
  NotificationResult,
  NotifyConfig,
  NotifyLogger,
  OtpService,
  SmsAdapter,
  TemplateRegistry,
} from '../../src/index.js';
import { T0, directoryD } from './otp-world.js';

export { IPA, T0 } from './otp-world.js';

export type FakeSms = ReturnType<typeof createFakeSmsAdapter>;
export type MemoryEmail = ReturnType<typeof createMemoryEmailAdapter>;

export interface LogLine {
  level: 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  message: string;
}

// A logger that keeps each call.
export interface LogRecorder extends NotifyLogger {
  lines: LogLine[];
  // The lines of 1 event.
  events(event: string): LogLine[];
  // All lines as 1 text.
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
    events: (event) => lines.filter((line) => line.fields.event === event),
    text: () => JSON.stringify(lines),
  };
}

// A row of notification_log as the admin reads it.
export type LogRow = Record<string, unknown>;

export interface AuditCounts {
  event: number;
  change: number;
  log: number;
}

export interface WorkerChanges {
  now?: () => Date; // the clock of the worker; default the clock of the service
  templates?: TemplateRegistry;
  email?: EmailAdapter; // the email adapter of W; default FE
  sms?: SmsAdapter; // the SMS adapter; default FS
}

export interface WorkerWorld {
  env: NotifyTestEnv & Record<string, string>; // K1 is env.OTP_HMAC_KEY, J1 is env.NOTIFY_JOB_KEY
  config: NotifyConfig;
  redis: Redis; // the client of the service
  queue: Queue;
  service: OtpService;
  fs: FakeSms;
  fe: MemoryEmail;
  log: LogRecorder;
  // Sets the clock of the service to T0 + seconds.
  at(seconds: number): void;
  // New settings (S0 with the changes), with a new notifier and a new service on the same queue.
  configure(changes: Record<string, string>): void;
  // Starts W: startNotificationWorker with the settings, the queue prefix, FS, FE and the log.
  startW(changes?: WorkerChanges): Promise<void>;
  // A log store on prb_central as prb_app.
  store(): NotificationLogStore;
  // The function of createNotificationProcessor with a log store on prb_central as prb_app.
  processor(changes?: WorkerChanges): (job: NotificationJob) => Promise<NotificationResult>;
  // Waits until the queue has no waiting, active, delayed or prioritized job.
  idle(): Promise<void>;
  // Waits until the check is true (each 50 ms, at most 30 s).
  until(check: () => boolean | Promise<boolean>): Promise<void>;
  logRows(): Promise<LogRow[]>;
  auditCounts(): Promise<AuditCounts>;
  // The audit_event rows of the job and the audit_change rows of its notification_log row.
  auditOf(jobId: string): Promise<{ events: LogRow[]; changes: LogRow[] }>;
  dump(): Promise<string>;
}

const CENTRAL = 'prb_central';
const WAIT_STEP_MS = 50;
const WAIT_LIMIT_MS = 30_000;

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 30 s');
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useWorkerWorld(): () => WorkerWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let pgWorld: AuditWorld | undefined;
  let world: WorkerWorld | undefined;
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
    const audit = pgWorld;
    const client = admin;
    await client.flushall();
    const prefix = `test-${randomUUID()}`;
    const redis = new Redis(url);
    const queueConnection = new Redis(url, { maxRetriesPerRequest: null });
    const queue = openNotificationQueue({ connection: queueConnection, prefix });
    closers.push(
      () => queue.close(),
      () => queueConnection.quit(),
      () => redis.quit(),
    );
    let current = T0;
    const now = () => new Date(current);
    const fs = createFakeSmsAdapter();
    const fe = createMemoryEmailAdapter();
    const log = logRecorder();

    // The settings S0 with the changes, and a new notifier and service on the same queue.
    const settings = (changes: Record<string, string>) => {
      const env = { ...notifyTestEnv(), ...changes };
      const config = loadNotifyConfig({ NODE_ENV: 'test', ...env });
      const notifier = createNotifier({
        queue,
        jobKey: config.notifyJobKey,
        attempts: config.attempts,
        backoffMs: config.backoffMs,
        now,
      });
      const service = createOtpService({ redis, config, notifier, directory: directoryD(), now });
      return { env, config, service };
    };

    const w: WorkerWorld = {
      ...settings({}),
      redis,
      queue,
      fs,
      fe,
      log,
      at(seconds) {
        current = T0 + seconds * 1000;
      },
      configure(changes) {
        Object.assign(w, settings(changes));
      },
      async startW(changes = {}) {
        const workerConnection = new Redis(url, { maxRetriesPerRequest: null });
        const worker = await startNotificationWorker({
          connection: workerConnection,
          prefix,
          centralDatabaseUrl: audit.appUrl,
          config: w.config,
          logger: log,
          sms: changes.sms ?? fs,
          email: changes.email ?? fe,
          now: changes.now ?? now,
          ...(changes.templates === undefined ? {} : { templates: changes.templates }),
        });
        // The worker closes before the queue and the connections.
        closers.unshift(
          () => worker.close(),
          () => workerConnection.quit(),
        );
      },
      store: () => createNotificationLogStore(audit.appDb(CENTRAL, 2)),
      processor(changes = {}) {
        return createNotificationProcessor({
          store: w.store(),
          config: w.config,
          logger: log,
          sms: changes.sms ?? fs,
          email: fe,
          now: changes.now ?? now,
          ...(changes.templates === undefined ? {} : { templates: changes.templates }),
        });
      },
      idle: () =>
        until(async () => {
          const counts = await queue.getJobCounts('wait', 'active', 'delayed', 'prioritized');
          return Object.values(counts).every((count) => count === 0);
        }),
      until,
      logRows: () =>
        withAdmin(audit, CENTRAL, async (c) => {
          const result = await c.query<LogRow>('select * from notification_log order by id');
          return result.rows;
        }),
      auditCounts: () =>
        withAdmin(audit, CENTRAL, async (c) => {
          const result = await c.query<AuditCounts>(
            'select (select count(*) from audit_event)::int as event, (select count(*) from audit_change)::int as change, (select count(*) from notification_log)::int as log',
          );
          const row = result.rows[0];
          if (row === undefined) throw new Error('no counts');
          return row;
        }),
      auditOf: (jobId) =>
        withAdmin(audit, CENTRAL, async (c) => {
          const events = await c.query<LogRow>(
            "select * from audit_event where object_type = 'notification' and object_id = $1 order by id",
            [jobId],
          );
          const changes = await c.query<LogRow>(
            "select * from audit_change where table_name = 'notification_log' and new_row ->> 'job_id' = $1 order by id",
            [jobId],
          );
          return { events: events.rows, changes: changes.rows };
        }),
      dump: () => dumpRedis(client),
    };
    world = w;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the worker world runs only in a test');
    return world;
  };
}
