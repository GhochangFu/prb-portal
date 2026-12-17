// A test support file (not a test): the world of the document job tests of the worker (R1-17). It
// is the copy of file-print-world.ts: 1 PostgreSQL server in state A (the drive database drive_a),
// 1 own Redis, 1 SeaweedFS (startObjectStore) and, for each test, a new queue prefix, a log
// capture, the memory handle of the telemetry, the fake PDF renderer, the fake SMS adapter and the
// memory e-mail adapter. The test starts the worker with start(); a test can also run with no
// worker. The seed of a submitted application is seedSubmittedApplication of @prb/documents.
import { randomUUID } from 'node:crypto';
import {
  createFakeRenderer,
  seedSubmittedApplication,
  A1,
  type FakeRenderer,
  type SeedOptions,
} from '@prb/documents/test-support';
import { createFileStore, type FileStore, type FilesConfig } from '@prb/files';
import {
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
  type EmailMessage,
  type FakeControls,
  type SmsMessage,
} from '@prb/notify';
import { startAuditWorld, withAdmin, driveDb, type AuditWorld } from '@prb/test-world';
import {
  notifyTestEnv,
  startObjectStore,
  startOwnRedis,
  type OwnRedis,
  type StartedObjectStore,
} from '@prb/testing';
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { Queue, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { loadWorkerConfig, type WorkerConfig } from '../src/config.js';
import { DOCUMENT_JOBS, QUEUES } from '../src/queues.js';
import { startWorker, type RunningWorker } from '../src/worker.js';
import { LogCapture, type LogLine } from './log-capture.js';

export const DRIVE = 'drive_a';
const DATABASE = driveDb(DRIVE);
const WAIT_STEP_MS = 50;
const WAIT_LIMIT_MS = 60_000;
const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;

/** The candidate values, keys and contents that no log line and no span may hold (TC-R1-17-55). */
export const FORBIDDEN_TEXTS = [
  'ANANYA',
  'রাহুল',
  'SUBHAS',
  '9876610001',
  'ananya@example.test',
  'WC24000001',
  'Kolkata',
  'কলকাতা',
  'documents/',
  'files/',
  'print/',
  'X-Amz-',
  '%PDF',
  '<html',
  'data:image',
  // Texts of the message templates.
  'is complete',
  'সম্পূর্ণ হয়েছে',
];

export interface DocumentRow {
  id: string;
  application_id: string;
  template_code: string;
  language: string;
}

export interface MessageRow {
  channel: string;
  state: string;
  job_id: string | null;
  template_code: string;
}

export type NotificationLogRow = Record<string, unknown>;

export interface StartOptions {
  /** Changes of the worker environment. */
  env?: Record<string, string>;
  /** False: the worker has no file settings. Default true. */
  files?: boolean;
}

export type SeedInput = Omit<SeedOptions, 'candidate'> & {
  candidate?: Partial<SeedOptions['candidate']>;
};

export interface DocumentsWorld {
  prefix: string;
  log: LogCapture;
  memory: TelemetryMemory;
  /** The client of the test (not of the worker). */
  redis: Redis;
  renderer: FakeRenderer;
  sms: ReturnType<typeof createFakeSmsAdapter> & FakeControls<SmsMessage>;
  email: ReturnType<typeof createMemoryEmailAdapter> & FakeControls<EmailMessage>;
  documentsQueue: Queue;
  sweepQueue: Queue;
  notificationQueue: Queue;
  /** The settings of the last start (or of the default environment). */
  config: WorkerConfig;
  /** The worker environment with the changes. */
  configOf(options?: StartOptions): WorkerConfig;
  /** Starts the worker with the options of the world. */
  start(options?: StartOptions): Promise<void>;
  seed(options?: SeedInput): Promise<{ applicationId: string; candidateId: string }>;
  /** Sets payment_state of an application (a test change as the superuser). */
  setPaymentState(applicationId: string, state: string): Promise<void>;
  /** Runs 1 SQL statement on the drive database as the superuser (session_replication_role replica). */
  sql<R extends object>(text: string, params?: unknown[]): Promise<R[]>;
  /** Adds 1 job of the sweep queue; the ID of the job. */
  addSweepJob(): Promise<string>;
  /** Adds 1 job of the queue `documents`; the ID of the job. */
  addJob(name: string, data: unknown, options?: JobsOptions): Promise<string>;
  waitForJob(
    queue: Queue,
    jobId: string,
  ): Promise<{
    state: string;
    attemptsMade: number;
    returnvalue: unknown;
    failedReason: string | undefined;
    stacktrace: string[];
  }>;
  /** Waits until the 3 queues have no waiting, active, delayed or prioritized job. */
  untilIdle(): Promise<void>;
  documents(applicationId: string): Promise<DocumentRow[]>;
  messages(applicationId: string): Promise<MessageRow[]>;
  /** The rows of notification_log that the test added. */
  notificationLog(): Promise<NotificationLogRow[]>;
  lines(): LogLine[];
  /** The text of the log lines and of the span names and attributes. */
  logText(): string;
  until(check: () => boolean | Promise<boolean>): Promise<void>;
}

export async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 60 s');
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useDocumentsWorld(): () => DocumentsWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let pg: AuditWorld | undefined;
  let objects: StartedObjectStore | undefined;
  let rootStore: FileStore | undefined;
  let fileStore: FileStore | undefined;
  let baseEnv: Record<string, string> | undefined;
  let filesEnv: Record<string, string> | undefined;
  const telemetry = startTelemetry(OFF, { serviceName: 'prb-worker', exporter: 'memory' });
  const memory = telemetry.memory as TelemetryMemory;
  let world: DocumentsWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    const [redis, audit, store] = await Promise.all([
      startOwnRedis(),
      startAuditWorld(),
      startObjectStore(),
    ]);
    own = redis;
    pg = audit;
    objects = store;
    admin = new Redis(redis.url);
    await audit.stateA();
    baseEnv = {
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: audit.appUrl,
      REDIS_URL: redis.url,
      LOG_LEVEL: 'info',
      AUDIT_S3_BUCKET: 'prb-audit-test',
      AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
      AUDIT_RETENTION_DAYS: '3650',
      ...notifyTestEnv(),
      NOTIFY_BACKOFF_MS: '100',
    };
    filesEnv = {
      FILES_S3_BUCKET: store.filesBucket,
      FILES_S3_ENDPOINT: store.endpoint,
      FILES_S3_PUBLIC_ENDPOINT: store.endpoint,
      FILES_S3_REGION: store.region,
      FILES_S3_ACCESS_KEY_ID: store.filesKeys.accessKeyId,
      FILES_S3_SECRET_ACCESS_KEY: store.filesKeys.secretAccessKey,
    };
    const files = loadWorkerConfig({ ...baseEnv, ...filesEnv }).files as FilesConfig;
    fileStore = createFileStore(files, {
      connectionTimeoutMs: 1000,
      requestTimeoutMs: 5000,
      maxAttempts: 1,
    });
    rootStore = createFileStore({ ...files, s3: { ...files.s3, ...store.rootKeys } });
  });

  afterAll(async () => {
    await telemetry.shutdown();
    fileStore?.close();
    rootStore?.close();
    admin?.disconnect();
    await own?.stop();
    await pg?.stop();
    await objects?.stop();
  });

  beforeEach(async () => {
    if (
      own === undefined ||
      admin === undefined ||
      pg === undefined ||
      objects === undefined ||
      rootStore === undefined ||
      fileStore === undefined ||
      baseEnv === undefined ||
      filesEnv === undefined
    ) {
      throw new Error('the world is not ready');
    }
    const audit = pg;
    const root = rootStore;
    const store = fileStore;
    const env = baseEnv;
    const filesSettings = filesEnv;
    await admin.flushall();
    memory.clear();
    await audit.guardOff(DATABASE, (client) =>
      client.query(
        'delete from document_todo; delete from application_message; delete from application_document; delete from application_edit; delete from application_draft; delete from application; delete from application_file',
      ),
    );
    await audit.guardOff('prb_central', (client) =>
      client.query('delete from public.candidate_account'),
    );
    const baseline = await withAdmin(audit, 'prb_central', async (c) => {
      const result = await c.query<{ id: string }>(
        'select coalesce(max(id), 0)::text as id from notification_log',
      );
      return result.rows[0]?.id ?? '0';
    });
    const prefix = `test-${randomUUID()}`;
    const log = new LogCapture();
    const redis = new Redis(own.url);
    const connection = new Redis(own.url, { maxRetriesPerRequest: null });
    const documentsQueue = new Queue(QUEUES.documents, { connection, prefix });
    const sweepQueue = new Queue(QUEUES.documentsSweep, { connection, prefix });
    const notificationQueue = new Queue(QUEUES.notification, { connection, prefix });
    closers.push(
      () => documentsQueue.close(),
      () => sweepQueue.close(),
      () => notificationQueue.close(),
      () => connection.quit(),
      () => redis.quit(),
    );
    const renderer = createFakeRenderer();
    const sms = createFakeSmsAdapter();
    const email = createMemoryEmailAdapter();
    const configOf = (options: StartOptions = {}): WorkerConfig =>
      loadWorkerConfig({
        ...env,
        ...(options.files === false ? {} : filesSettings),
        ...options.env,
      });
    const all = [sweepQueue, documentsQueue, notificationQueue];

    const w: DocumentsWorld = {
      prefix,
      log,
      memory,
      redis,
      renderer,
      sms,
      email,
      documentsQueue,
      sweepQueue,
      notificationQueue,
      config: configOf(),
      configOf,
      async start(options = {}) {
        w.config = configOf(options);
        const running: RunningWorker = await startWorker(w.config, {
          prefix,
          schedule: false,
          logStream: log,
          fileStore: store,
          pdfRenderer: renderer,
          smsAdapter: sms,
          emailAdapter: email,
          telemetry,
        });
        // The worker closes before the queues and the connections.
        closers.unshift(() => running.close());
      },
      seed: (options = {}) =>
        seedSubmittedApplication(
          { audit, store: root },
          { ...options, candidate: { ...A1, ...options.candidate } },
        ),
      async setPaymentState(applicationId, state) {
        await audit.guardOff(DATABASE, (client) =>
          client.query(
            "update application set payment_state = $2, fee = case when $2 = 'not_required' then 0 end where id = $1::bigint",
            [applicationId, state],
          ),
        );
      },
      sql: <R extends object>(text: string, params: unknown[] = []) =>
        audit.guardOff(DATABASE, async (client) => (await client.query(text, params)).rows as R[]),
      async addSweepJob() {
        const job = await sweepQueue.add(
          DOCUMENT_JOBS.sweep,
          {},
          { jobId: `sweep-${randomUUID()}`, attempts: 1 },
        );
        return job.id ?? '';
      },
      async addJob(name, data, options = {}) {
        const job = await documentsQueue.add(name, data, {
          jobId: `test-${randomUUID()}`,
          attempts: 1,
          ...options,
        });
        return job.id ?? '';
      },
      async waitForJob(queue, jobId) {
        let found:
          | {
              state: string;
              attemptsMade: number;
              returnvalue: unknown;
              failedReason: string | undefined;
              stacktrace: string[];
            }
          | undefined;
        await until(async () => {
          const state = await queue.getJobState(jobId);
          if (state !== 'completed' && state !== 'failed') return false;
          const job = await queue.getJob(jobId);
          if (job === undefined) return false;
          found = {
            state,
            attemptsMade: job.attemptsMade,
            returnvalue: job.returnvalue,
            failedReason: job.failedReason,
            stacktrace: job.stacktrace ?? [],
          };
          return true;
        });
        if (found === undefined) throw new Error('no job');
        return found;
      },
      async untilIdle() {
        // The order of the queues: a job adds the jobs of the next queue before it ends.
        const idle = async (): Promise<boolean> => {
          for (const queue of all) {
            const counts = await queue.getJobCounts('wait', 'active', 'delayed', 'prioritized');
            if (Object.values(counts).some((count) => count > 0)) return false;
          }
          return true;
        };
        await until(idle);
        await until(idle);
      },
      documents: (applicationId) =>
        withAdmin(audit, DATABASE, async (c) => {
          const result = await c.query<DocumentRow>(
            'select id::text as id, application_id::text as application_id, template_code, language from application_document where application_id = $1::bigint order by id',
            [applicationId],
          );
          return result.rows;
        }),
      messages: (applicationId) =>
        withAdmin(audit, DATABASE, async (c) => {
          const result = await c.query<MessageRow>(
            "select channel, state, job_id::text as job_id, template_code from application_message where application_id = $1::bigint order by case channel when 'sms' then 0 else 1 end",
            [applicationId],
          );
          return result.rows;
        }),
      notificationLog: () =>
        withAdmin(audit, 'prb_central', async (c) => {
          const result = await c.query<NotificationLogRow>(
            'select job_id::text as job_id, channel, template_code, status, attempts, error_code from notification_log where id > $1::bigint order by id',
            [baseline],
          );
          return result.rows;
        }),
      lines: () => log.parsed(),
      logText: () =>
        [
          log.text,
          JSON.stringify(memory.spans.map((s) => ({ name: s.name, attributes: s.attributes }))),
        ].join('\n'),
      until,
    };
    world = w;
  });

  afterEach(async () => {
    const w = world;
    world = undefined;
    try {
      // TC-R1-17-55: no log line and no span of a test holds a candidate value, a key, a content,
      // the store endpoint or a setting value of the world.
      if (w !== undefined && objects !== undefined && baseEnv !== undefined) {
        const text = w.logText();
        const settings = [
          objects.endpoint,
          objects.filesKeys.secretAccessKey,
          objects.filesKeys.accessKeyId,
          baseEnv.NOTIFY_JOB_KEY ?? 'NOTIFY_JOB_KEY',
          baseEnv.OTP_HMAC_KEY ?? 'OTP_HMAC_KEY',
        ];
        for (const value of [...FORBIDDEN_TEXTS, ...settings]) {
          expect(text, value).not.toContain(value);
        }
      }
    } finally {
      for (const close of closers.splice(0)) await close();
    }
  });

  return () => {
    if (world === undefined) throw new Error('no world');
    return world;
  };
}
