// R1-108: the alerts to the super admins (owner answer Q8): the job drive-alert on the queue
// drive-alert adds 1 e-mail for each alert row of the central database, each 60 s by its job
// scheduler. The rows come from the triggers of 0038; these tests insert the versions and the
// publish rows by SQL and run the job through Redis and the worker, with the memory e-mail adapter.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SpanKind } from '@opentelemetry/api';
import {
  NotifyError,
  PermanentSendError,
  TransientSendError,
  createMemoryEmailAdapter,
  createNotifier,
  formatIndianTime,
  openNotificationQueue,
} from '@prb/notify';
import type { EmailAdapter, NotificationQueue, Notifier } from '@prb/notify';
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import {
  ADMIN,
  MIGRATOR,
  RECORDER,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
  type Login,
} from '@prb/test-world';
import { freePort, notifyTestEnv, startOwnRedis, type OwnRedis } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { runDriveAlertJob } from '../src/drive-alert.js';
import { QUEUES } from '../src/queues.js';
import { startWorker, type WorkerOptions } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const CENTRAL = 'prb_central';
const JOB = 'drive-alert';
const JOB_TIMEOUT = 45_000;
const WAIT_LIMIT_MS = 30_000;
const DRIVE = 'kp_cons_2027';
const OTHER = 'kp_si_2027';
const CONTENT = '{"title":"SECRET-CONFIG-VALUE"}';
const REASON = 'SECRET-REASON';
const DAY_MS = 86_400_000;

type StaffKey = 'SA1' | 'SA2' | 'SA3' | 'SA4' | 'PA1' | 'PU1' | 'VO1';
const STAFF: Record<StaffKey, { role: string; status: string }> = {
  SA1: { role: 'super_admin', status: 'active' },
  SA2: { role: 'super_admin', status: 'active' },
  SA3: { role: 'super_admin', status: 'active' },
  SA4: { role: 'super_admin', status: 'disabled' },
  PA1: { role: 'prb_admin', status: 'active' },
  PU1: { role: 'prb_user', status: 'active' },
  VO1: { role: 'vle_operator', status: 'active' },
};
const emailOf = (key: string): string => `${key.toLowerCase()}@prb.example.test`;
/** The addresses of the 3 active super admins. */
const ALL = ['SA1', 'SA2', 'SA3'].map(emailOf);

let own: OwnRedis;
let world: AuditWorld;
let ids: Record<StaffKey, string>;
let prefix: string;
const closers: (() => Promise<unknown>)[] = [];

const telemetry = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60_000, warnDisabled: false },
  { serviceName: 'prb-worker', exporter: 'memory' },
);
const memory = telemetry.memory as TelemetryMemory;

// Statements as the superuser with no trigger: a clean-up, or a state that no login can make.
function direct<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return world.guardOff(CENTRAL, fn);
}

// 1 transaction of a login with the audit context of a person.
async function commitAs<T>(
  login: Login,
  actor: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  return withLogin(world, login, CENTRAL, async (client) => {
    await client.query('begin');
    await client.query(
      "select set_config('prb.actor_id', $1, true), set_config('prb.actor_role', 'super_admin', true), set_config('prb.reason', $2, true)",
      [actor, REASON],
    );
    const result = await fn(client);
    await client.query('commit');
    return result;
  });
}

async function insertStaff(key: string, role: string, status: string): Promise<string> {
  const id = randomUUID();
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  await direct((client) =>
    client.query(
      'insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, false, now(), now())',
      [
        id,
        emailOf(key),
        `NAME ${key}`,
        role,
        status,
        `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`,
      ],
    ),
  );
  return id;
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const insertVersion = (client: pg.Client, driveCode: string, version: number) =>
  client.query(
    "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2::int, $3, $4, $1 || '.v' || $2::int)",
    [driveCode, version, sha256(CONTENT), CONTENT],
  );

/** A version of the command (the login prb_migrator). */
async function record(driveCode: string, version: number): Promise<void> {
  await commitAs(MIGRATOR, 'operator', (client) => insertVersion(client, driveCode, version));
}

/** The version becomes live: a new publish row, or a new state of the row. The old one ends. */
async function publish(driveCode: string, version: number, liveAt = new Date()): Promise<void> {
  await commitAs(ADMIN, ids.SA2, async (client) => {
    await client.query(
      "update drive_config_publish set state = 'superseded', superseded_at = now() where drive_code = $1 and state = 'published'",
      [driveCode],
    );
    await client.query(
      "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, published_by, published_at, live_at) values ($1, $2, 'published', $3, $4, now(), $5, now(), $4, now(), $6) on conflict (drive_code, version) do update set state = 'published', superseded_at = null",
      [driveCode, version, sha256(CONTENT), ids.SA1, ids.SA2, liveAt],
    );
  });
}

interface AlertRow {
  id: string;
  kind: string;
  version: number;
  staff_id: string;
  created_at: Date;
  processed_at: Date | null;
}

function alertRows(): Promise<AlertRow[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<AlertRow>(
      'select id::text, kind, version, staff_id::text, created_at, processed_at from drive_config_alert order by created_at, id',
    );
    return result.rows;
  });
}

async function pendingCount(): Promise<number> {
  return (await alertRows()).filter((row) => row.processed_at === null).length;
}

interface MessageRow {
  job_id: string;
  recipient: string;
  template_code: string;
  status: string;
  error_code: string | null;
  purpose: string;
}

function messageRows(): Promise<MessageRow[]> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<MessageRow>(
      'select job_id::text, recipient, template_code, status, error_code, purpose from notification_log order by id',
    );
    return result.rows;
  });
}

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 30 s');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// The worker environment of hold-jobs.test.ts. A change with the value undefined removes a name.
const notifyEnv = notifyTestEnv();
function workerConfig(changes: Record<string, string | undefined> = {}) {
  return loadWorkerConfig({
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: world.appUrl,
    REDIS_URL: own.url,
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyEnv,
    NOTIFY_ATTEMPTS: '2',
    NOTIFY_BACKOFF_MS: '100',
    ...changes,
  });
}

function connect(url = own.url): Redis {
  const connection = new Redis(url, { maxRetriesPerRequest: null });
  connection.on('error', () => undefined);
  return connection;
}

interface Started {
  log: LogCapture;
  email: ReturnType<typeof createMemoryEmailAdapter>;
  /** Adds the alert job and waits for its end. */
  run(): Promise<unknown>;
  /** Waits until the queue `notification` has no job to do. */
  idle(): Promise<void>;
  /** The recipients of the sent e-mails. */
  recipients(): string[];
  notifications: Queue;
  alerts: Queue;
  close(): Promise<void>;
}

async function start(
  options: Partial<WorkerOptions> = {},
  changes: Record<string, string | undefined> = {},
): Promise<Started> {
  const log = new LogCapture();
  const email = createMemoryEmailAdapter();
  const worker = await startWorker(workerConfig(changes), {
    prefix,
    schedule: false,
    logStream: log,
    emailAdapter: email,
    ...options,
  });
  const connection = connect();
  const alerts = new Queue(QUEUES.driveAlert, { connection, prefix });
  const notifications = openNotificationQueue({ connection, prefix });
  const events = new QueueEvents(QUEUES.driveAlert, { connection: { url: own.url }, prefix });
  await events.waitUntilReady();
  let open = true;
  const close = async (): Promise<void> => {
    if (!open) return;
    open = false;
    await worker.close();
    await events.close();
    await alerts.close();
    await notifications.close();
    await connection.quit();
  };
  closers.push(close);
  return {
    log,
    email,
    alerts,
    notifications,
    close,
    run: async () => {
      const job = await alerts.add(JOB, {}, { jobId: `run-${randomUUID()}` });
      return job.waitUntilFinished(events, JOB_TIMEOUT);
    },
    idle: () =>
      until(async () => {
        const counts = await notifications.getJobCounts('wait', 'active', 'delayed', 'prioritized');
        return Object.values(counts).every((count) => count === 0);
      }),
    recipients: () => email.sent.map((message) => message.to).sort(),
  };
}

/** A log line has no address, no name, no configuration value and no reason. */
function expectCleanLog(log: LogCapture): void {
  expect(log.text).not.toMatch(/@prb|NAME |SECRET/);
}

const linesOf = (log: LogCapture, event: string) =>
  log.parsed().filter((line) => line.event === event);

beforeAll(async () => {
  [own, world] = await Promise.all([startOwnRedis(), startAuditWorld()]);
  await world.stateA();
  await direct(async (client) => {
    for (const code of [DRIVE, OTHER]) {
      await client.query(
        "insert into drive_database (drive_code, host, port, database_name, state) values ($1, 'localhost', 5432, 'prb_drive_' || $1, 'creating')",
        [code],
      );
    }
  });
}, 300_000);

beforeEach(async () => {
  prefix = `t108-${randomUUID().slice(0, 8)}`;
  memory.clear();
  await direct(async (client) => {
    for (const table of [
      'notification_log',
      'drive_config_alert',
      'drive_config_record_request',
      'drive_config_draft_test_set',
      'drive_config_draft_writer',
      'drive_config_draft',
      'drive_config_publish',
      'drive_config_version',
      'staff_account',
    ]) {
      await client.query(`delete from ${table}`);
    }
  });
  const made: Partial<Record<StaffKey, string>> = {};
  for (const key of Object.keys(STAFF) as StaffKey[]) {
    made[key] = await insertStaff(key, STAFF[key].role, STAFF[key].status);
  }
  ids = made as Record<StaffKey, string>;
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
  await telemetry.shutdown();
  await Promise.all([own.stop(), world.stop()]);
});

describe('the alert of a recorded version', () => {
  it('TC-R1-108-119 1 e-mail to each active super admin for each recorded version', async () => {
    await record(DRIVE, 1);
    await record(DRIVE, 2);
    const s = await start();
    expect(await s.run()).toEqual({ added: 6, skipped: 0, refused: 0, kept: 0 });
    await s.idle();

    expect(s.recipients()).toEqual([...ALL, ...ALL].sort());
    const rows = await alertRows();
    for (const version of [1, 2]) {
      const created = rows.find((row) => row.version === version)?.created_at ?? new Date(0);
      const time = `${formatIndianTime(created)} IST`;
      const messages = s.email.sent.filter((message) =>
        message.text.startsWith(`Version ${String(version)} `),
      );
      expect(messages.map((message) => message.to).sort()).toEqual(ALL);
      for (const message of messages) {
        expect(message.subject).toBe('WBPRB: a configuration version was recorded');
        expect(message.text).toBe(
          `Version ${String(version)} of the drive ${DRIVE} was recorded on ${time}. You get this message because you are a super admin. If you do not know this change, open the version in the admin console and tell the technical team at once. Do not approve it.`,
        );
      }
    }
    expect(rows.every((row) => row.processed_at !== null)).toBe(true);
    // The row ID is the job ID of the message.
    const log = await messageRows();
    expect(log.map((row) => row.job_id).sort()).toEqual(rows.map((row) => row.id).sort());
    expect(new Set(log.map((row) => row.purpose))).toEqual(new Set(['drive_config_alert']));
    expectCleanLog(s.log);
  });

  it('TC-R1-108-119 (persons) a person who lost the role or the account gets no e-mail', async () => {
    await record(DRIVE, 1);
    await direct(async (client) => {
      await client.query("update staff_account set status = 'disabled' where id = $1", [ids.SA2]);
      await client.query("update staff_account set role = 'prb_admin' where id = $1", [ids.SA3]);
    });
    const s = await start();
    expect(await s.run()).toEqual({ added: 1, skipped: 2, refused: 0, kept: 0 });
    await s.idle();
    expect(s.recipients()).toEqual([emailOf('SA1')]);
    expect(await pendingCount()).toBe(0);
  });

  it('TC-R1-108-119 (telemetry) the job has its name in the telemetry', async () => {
    const s = await start({ telemetry });
    await s.run();
    const spans = () =>
      memory.spans.filter(
        (span) =>
          span.kind === SpanKind.CONSUMER &&
          span.attributes['messaging.destination.name'] === QUEUES.driveAlert,
      );
    await until(() => spans().length > 0);
    const points = (await memory.points()).filter(
      (point) =>
        point.metric === 'prb.worker.job.duration' &&
        point.attributes['prb.queue'] === QUEUES.driveAlert,
    );
    expect(points.map((point) => point.attributes['prb.job.name'])).toEqual([JOB]);
  });

  it('TC-R1-108-119 (scheduler) the job runs each 60 s with 1 attempt', async () => {
    const s = await start({ schedule: true });
    const schedulers = await s.alerts.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(schedulers[0]).toMatchObject({ key: JOB, name: JOB, every: 60_000 });
    expect(schedulers[0]?.template?.opts?.attempts).toBe(1);
    // The first job of the scheduler runs at once.
    await until(async () => (await s.alerts.getCompletedCount()) >= 1);
  });

  it('TC-R1-108-119 (job name) a job with another name fails', async () => {
    const s = await start();
    await s.alerts.add('other-job', {}, { jobId: 'other' });
    await until(async () => (await s.alerts.getFailedCount()) === 1);
    expect((await s.alerts.getJob('other'))?.failedReason).toBe('Error');
    expect(linesOf(s.log, 'drive_alert_job_failed')).toHaveLength(1);
  });
});

describe('the alert of a publish', () => {
  it('TC-R1-108-120 each version that becomes live gives 1 e-mail to each active super admin', async () => {
    const s = await start();
    await record(DRIVE, 1);
    await record(DRIVE, 2);
    await s.run();
    await s.idle();
    s.email.sent.splice(0);

    await publish(DRIVE, 1);
    await s.run();
    await s.idle();
    expect(s.recipients()).toEqual(ALL);
    const created = (await alertRows()).at(-1)?.created_at ?? new Date(0);
    for (const message of s.email.sent) {
      expect(message.subject).toBe('WBPRB: a configuration version was published');
      expect(message.text).toBe(
        `Version 1 of the drive ${DRIVE} was published on ${formatIndianTime(created)} IST. Candidates see it now. You get this message because you are a super admin. If you do not know this change, tell the technical team at once.`,
      );
    }

    // A version that waits gives nothing.
    s.email.sent.splice(0);
    await record(OTHER, 1);
    await commitAs(ADMIN, ids.SA1, (client) =>
      client.query(
        "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at) values ($1, 1, 'prepared', $2, $3, now())",
        [OTHER, sha256(CONTENT), ids.SA1],
      ),
    );
    await s.run();
    await s.idle();
    expect(s.email.sent.filter((message) => message.text.includes('published'))).toEqual([]);

    // 2 versions become live between 2 runs, then version 1 becomes live again.
    s.email.sent.splice(0);
    await publish(DRIVE, 2);
    await publish(DRIVE, 1);
    expect(await s.run()).toMatchObject({ added: 6 });
    await s.idle();
    expect(s.recipients()).toEqual([...ALL, ...ALL].sort());
    expect(s.email.sent.map((message) => message.text.slice(0, 10)).sort()).toEqual([
      ...Array.from({ length: 3 }, () => 'Version 1 '),
      ...Array.from({ length: 3 }, () => 'Version 2 '),
    ]);
  });
});

describe('1 time and after a fault', () => {
  it('TC-R1-108-121 more runs, 2 workers and a restart give each person 1 e-mail', async () => {
    await record(DRIVE, 1);
    await publish(DRIVE, 1);
    const a = await start();
    const b = await start();
    await Promise.all([a.run(), b.run(), a.run()]);
    await a.idle();
    const both = [...ALL, ...ALL].sort();
    expect([...a.recipients(), ...b.recipients()].sort()).toEqual(both);
    await a.close();
    await b.close();

    // A worker that stopped after the send and before the mark, with the finished jobs removed.
    const c = await start();
    await c.notifications.obliterate({ force: true });
    await direct((client) => client.query('update drive_config_alert set processed_at = null'));
    expect(await c.run()).toEqual({ added: 0, skipped: 6, refused: 0, kept: 0 });
    await c.idle();
    expect(c.email.sent).toEqual([]);
    expect(await pendingCount()).toBe(0);
    expect(linesOf(c.log, 'notification_duplicate')).toEqual([]);

    // A new prepare of the version gives no alert.
    await commitAs(ADMIN, ids.SA1, (client) =>
      client.query("update drive_config_publish set state = 'prepared' where drive_code = $1", [
        DRIVE,
      ]),
    );
    expect(await c.run()).toEqual({ added: 0, skipped: 0, refused: 0, kept: 0 });
    const log = await messageRows();
    expect(log.map((row) => row.recipient).sort()).toEqual(both);
  });

  it('TC-R1-108-121 (parallel) 2 runs at the same time give 1 message row for each person', async () => {
    await record(DRIVE, 1);
    const s = await start();
    const notifier = notifierOn(s.notifications);
    const log = new LogCapture();
    const run = () =>
      runDriveAlertJob({ centralDatabaseUrl: world.appUrl, logger: loggerOn(log), notifier });
    await Promise.all([run(), run()]);
    await s.idle();
    expect((await messageRows()).map((row) => row.recipient).sort()).toEqual(ALL);
    expect(s.recipients()).toEqual(ALL);
  });

  it('TC-R1-108-122 (1) an e-mail that fails is in the message log with 1 error line', async () => {
    await record(DRIVE, 1);
    const s = await start();
    s.email.failNext(Infinity, () => new TransientSendError('sa1@prb.example.test'));
    await s.run();
    await s.idle();
    await until(async () => (await messageRows()).length === 3);
    expect((await messageRows()).map((row) => row.status)).toEqual(['failed', 'failed', 'failed']);
    const errors = s.log.parsed().filter((line) => Number(line.level) >= 50);
    expect(errors).toHaveLength(3);
    expect(await pendingCount()).toBe(0);
    expectCleanLog(s.log);
  });

  it('TC-R1-108-122 (2) the fault of 1 address does not stop the others', async () => {
    await record(DRIVE, 1);
    const email = createMemoryEmailAdapter();
    const adapter: EmailAdapter = {
      provider: 'memory',
      send: (message) =>
        message.to === emailOf('SA2')
          ? Promise.reject(new PermanentSendError('refused'))
          : email.send(message),
    };
    const s = await start({ emailAdapter: adapter });
    await s.run();
    await s.idle();
    await until(async () => (await messageRows()).length === 3);
    expect(email.sent.map((message) => message.to).sort()).toEqual([
      emailOf('SA1'),
      emailOf('SA3'),
    ]);
    expectCleanLog(s.log);
  });

  it('TC-R1-108-122 (3) with no Redis the rows wait, then each one goes out 1 time', async () => {
    await record(DRIVE, 1);
    await publish(DRIVE, 1);
    const connection = connect(`redis://127.0.0.1:${String(await freePort())}`);
    const closed = openNotificationQueue({ connection, prefix });
    closed.on('error', () => undefined);
    closers.push(async () => {
      connection.disconnect();
      await closed.close().catch(() => undefined);
    });
    const log = new LogCapture();
    const began = Date.now();
    await expect(
      runDriveAlertJob({
        centralDatabaseUrl: world.appUrl,
        logger: loggerOn(log),
        notifier: notifierOn(closed),
      }),
    ).rejects.toMatchObject({ code: 'drive_alert_queue_timeout' });
    expect(Date.now() - began).toBeLessThan(15_000);
    expect(await pendingCount()).toBe(6);

    const s = await start();
    await s.run();
    await s.run();
    await s.idle();
    expect(s.recipients()).toEqual([...ALL, ...ALL].sort());
    expect(await pendingCount()).toBe(0);
  });

  it('TC-R1-108-122 (4) with no adapter setting the worker starts and the rows wait', async () => {
    await record(DRIVE, 1);
    const s = await start({ schedule: true }, { SMS_ADAPTER: undefined, EMAIL_ADAPTER: undefined });
    const lines = linesOf(s.log, 'drive_alert_disabled');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe(40);
    expect(await s.alerts.getJobSchedulers()).toEqual([]);
    expect(await pendingCount()).toBe(3);
  });

  it('TC-R1-108-122 (5) a bad address is marked with 1 error line and stops no other alert', async () => {
    await record(DRIVE, 1);
    await direct(async (client) => {
      await client.query("update staff_account set email = 'a@prb-.in' where id = $1", [ids.SA2]);
      await client.query(
        "update drive_config_alert set created_at = now() - interval '1 hour' where staff_id = $1",
        [ids.SA2],
      );
    });
    const [oldest] = await alertRows();
    expect(oldest?.staff_id).toBe(ids.SA2);
    const s = await start();
    expect(await s.run()).toEqual({ added: 2, skipped: 0, refused: 1, kept: 0 });
    await s.idle();
    expect(s.recipients()).toEqual([emailOf('SA1'), emailOf('SA3')]);
    expect(await pendingCount()).toBe(0);
    const lines = linesOf(s.log, 'drive_alert_refused');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 50,
      alertId: oldest?.id,
      staffId: ids.SA2,
      errorCode: 'invalid_recipient',
    });
    expect(s.log.text).not.toContain('prb-.in');
    expectCleanLog(s.log);

    // A later alert goes out.
    await publish(DRIVE, 1);
    expect(await s.run()).toMatchObject({ added: 2, refused: 1 });
  });

  it('TC-R1-108-122 (5, code) a fault of the code keeps its row and the others go out', async () => {
    await record(DRIVE, 1);
    const [first] = await alertRows();
    const s = await start();
    const good = notifierOn(s.notifications);
    const notifier: Notifier = {
      enqueue: (input) =>
        input.jobId === first?.id
          ? Promise.reject(new NotifyError('unknown_template'))
          : good.enqueue(input),
    };
    const log = new LogCapture();
    const run = await runDriveAlertJob({
      centralDatabaseUrl: world.appUrl,
      logger: loggerOn(log),
      notifier,
    });
    expect(run).toEqual({ added: 2, skipped: 0, refused: 0, kept: 1 });
    const waiting = (await alertRows()).filter((row) => row.processed_at === null);
    expect(waiting.map((row) => row.id)).toEqual([first?.id]);
    expect(log.parsed()).toHaveLength(1);
    expect(log.parsed()[0]).toMatchObject({
      event: 'drive_alert_not_added',
      alertId: first?.id,
      errorCode: 'unknown_template',
    });
    // A corrected release sends it.
    expect(await s.run()).toMatchObject({ added: 1 });
    await s.idle();
    expect(s.recipients()).toEqual(ALL);
  });

  it('TC-R1-108-122 (database) a run with no database gives 1 error line of the job', async () => {
    const port = String(await freePort());
    const s = await start(
      {},
      { CENTRAL_DATABASE_URL: world.appUrl.replace(`:${String(world.port)}/`, `:${port}/`) },
    );
    await expect(s.run()).rejects.toThrow();
    await until(() => linesOf(s.log, 'drive_alert_job_failed').length > 0);
    expect(linesOf(s.log, 'drive_alert_job_failed')).toHaveLength(1);
    expect(s.log.text).not.toContain('postgres://');
  });
});

describe('the source of the alerts', () => {
  it('TC-R1-108-123 the rows of the logins prb_recorder and prb_admin give the alerts, with no API', async () => {
    const candidates = '{"candidates":[]}';
    // The send by SQL as prb_admin, the claim and the version as prb_recorder.
    const request = await commitAs(ADMIN, ids.SA1, async (client) => {
      const draft = await client.query<{ id: string }>(
        'insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by) values ($1, 1, $2, $1, 1, $3, $4, $4) returning id',
        [DRIVE, CONTENT, sha256('source'), ids.SA1],
      );
      const id = draft.rows[0]?.id ?? '';
      await client.query(
        'insert into drive_config_draft_test_set (draft_id, candidates, open_points) values ($1, $2, null)',
        [id, candidates],
      );
      const made = await client.query<{ id: string }>(
        'insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, open_points_hash, requested_by, reason) values ($1, $2, 1, 1, $3, $4, null, $5, $6) returning id',
        [id, DRIVE, sha256(CONTENT), sha256(candidates), ids.SA1, REASON],
      );
      await client.query("update drive_config_draft set state = 'sent' where id = $1", [id]);
      return made.rows[0]?.id ?? '';
    });
    await withLogin(world, RECORDER, CENTRAL, async (client) => {
      await client.query(
        "update drive_config_record_request set state = 'running', attempts = attempts + 1, claimed_at = now() where id = $1",
        [request],
      );
      await insertVersion(client, DRIVE, 1);
    });
    await publish(DRIVE, 1, new Date(Date.now() - 365 * DAY_MS));

    const s = await start();
    expect(await s.run()).toMatchObject({ added: 6 });
    await s.idle();
    const texts = s.email.sent.map((message) => message.subject).sort();
    expect(texts).toEqual([
      ...Array.from({ length: 3 }, () => 'WBPRB: a configuration version was published'),
      ...Array.from({ length: 3 }, () => 'WBPRB: a configuration version was recorded'),
    ]);
  });

  it('TC-R1-108-124 (2) and (3) the alerts of a stop of 3 days go out, and a later super admin gets none', async () => {
    await record(DRIVE, 1);
    await publish(DRIVE, 1);
    await direct((client) =>
      client.query("update drive_config_alert set created_at = created_at - interval '3 days'"),
    );
    const sa5 = await insertStaff('SA5', 'super_admin', 'active');
    expect((await alertRows()).filter((row) => row.staff_id === sa5)).toEqual([]);
    const s = await start();
    expect(await s.run()).toMatchObject({ added: 6 });
    await s.idle();
    expect(s.recipients()).toEqual([...ALL, ...ALL].sort());
    // The time of the text is the time of the change, not of the send.
    const created = (await alertRows())[0]?.created_at ?? new Date(0);
    expect(s.email.sent[0]?.text).toContain(formatIndianTime(created).slice(0, 10));
  });
});

function notifierOn(queue: Queue): Notifier {
  const { notify } = workerConfig();
  if (notify === null) throw new Error('no notify settings');
  const port: NotificationQueue = {
    add: (name, data, options) => queue.add(name, data, options),
  };
  return createNotifier({
    queue: port,
    jobKey: notify.notifyJobKey,
    attempts: notify.attempts,
    backoffMs: notify.backoffMs,
  });
}

// A logger that writes each line to a capture, as pino does.
function loggerOn(log: LogCapture) {
  const write = (level: number) => (fields: object) => {
    log.write(`${JSON.stringify({ level, ...fields })}\n`);
  };
  return { info: write(30), error: write(50) };
}
