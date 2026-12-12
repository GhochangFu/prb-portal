// A test support file (not a test): the world of the print copy tests of the worker (R1-15). 1
// PostgreSQL server with the drive database drive_a (all migrations), 1 own Redis, 1 SeaweedFS
// (startObjectStore) and, for each test, a worker with a new queue prefix, a log capture and the
// memory handle of the telemetry. The helpers put a file object with the root keys and insert a
// `checked` row as the superuser with the triggers off (a test setup, no audit row).
import { randomUUID } from 'node:crypto';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { createFileStore, newObjectKey, type FileStore, type FilesConfig } from '@prb/files';
import { sha } from '@prb/files/test-support';
import { startAuditWorld, withAdmin, driveDb, type AuditWorld } from '@prb/test-world';
import {
  notifyTestEnv,
  startObjectStore,
  startOwnRedis,
  type OwnRedis,
  type StartedObjectStore,
} from '@prb/testing';
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { Queue } from 'bullmq';
import type pg from 'pg';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { loadWorkerConfig, type WorkerConfig } from '../src/config.js';
import { FILE_JOBS, QUEUES } from '../src/queues.js';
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

export interface FileRow {
  id: string;
  candidate_id: string;
  slot: string;
  object_key: string;
  sha256: string;
  state: string;
  print_key: string | null;
  print_size_bytes: number | null;
  print_sha256: string | null;
  print_state: string;
}

export interface EventRow {
  action: string;
  actor_id: string | null;
  actor_role: string;
  ip: string | null;
  object_type: string | null;
  object_id: string | null;
  new_value: unknown;
  request_id: string | null;
}

export interface CheckedFile {
  id: string;
  key: string;
  candidateId: string;
}

export interface JobOptions {
  jobId?: string;
  attempts?: number;
  backoff?: { type: 'fixed' | 'exponential'; delay: number };
}

export interface FilePrintWorld {
  config: WorkerConfig;
  prefix: string;
  log: LogCapture;
  memory: TelemetryMemory;
  store: StartedObjectStore;
  printQueue: Queue;
  sweepQueue: Queue;
  /** Puts the object with the root keys and inserts a row (state `checked` unless given). */
  checkedFile(
    slot: string,
    bytes: Uint8Array,
    options?: { candidateId?: string; state?: string; printState?: string },
  ): Promise<CheckedFile>;
  /** Sets the state of a row (a test setup). */
  setState(id: string, state: string): Promise<void>;
  /** Sets the state of the drive database of drive_a in the central database (a test setup). */
  setDriveState(state: 'creating' | 'ready'): Promise<void>;
  /** Puts other bytes at a key, with the root keys (ROOTPUT). */
  rootPut(key: string, bytes: Uint8Array): Promise<void>;
  addPrintJob(fileId: string, options?: JobOptions): Promise<string>;
  /** Adds a job of the sweep queue; the ID of the job. */
  addSweepJob(): Promise<string>;
  waitForJob(queue: Queue, jobId: string): Promise<{ state: string; attemptsMade: number }>;
  objectAt(key: string): Promise<Uint8Array | undefined>;
  /** The count of the objects under print/ in the files bucket (all tests of the file). */
  printObjectCount(): Promise<number>;
  fileRow(id: string): Promise<FileRow>;
  /** The audit events of the print jobs that the test made. */
  events(): Promise<EventRow[]>;
  lines(): LogLine[];
  until(check: () => boolean | Promise<boolean>): Promise<void>;
  /** The 4 checks of L10 on the lines, the spans and the rows of the test. */
  expectNoFileSecret(): Promise<void>;
}

export async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the condition is not true after 60 s');
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useFilePrintWorld(): () => FilePrintWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let pg: AuditWorld | undefined;
  let objects: StartedObjectStore | undefined;
  let rootStore: FileStore | undefined;
  let fileStore: FileStore | undefined;
  let config: WorkerConfig | undefined;
  const telemetry = startTelemetry(OFF, { serviceName: 'prb-worker', exporter: 'memory' });
  const memory = telemetry.memory as TelemetryMemory;
  let world: FilePrintWorld | undefined;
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
    config = loadWorkerConfig({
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
      FILES_S3_BUCKET: store.filesBucket,
      FILES_S3_ENDPOINT: store.endpoint,
      FILES_S3_PUBLIC_ENDPOINT: store.endpoint,
      FILES_S3_REGION: store.region,
      FILES_S3_ACCESS_KEY_ID: store.filesKeys.accessKeyId,
      FILES_S3_SECRET_ACCESS_KEY: store.filesKeys.secretAccessKey,
    });
    const files = config.files as FilesConfig;
    // Short timeouts: a stopped store must fail an attempt at once.
    fileStore = createFileStore(files, {
      connectionTimeoutMs: 1000,
      requestTimeoutMs: 2000,
      maxAttempts: 1,
    });
    rootStore = createFileStore({
      ...files,
      s3: { ...files.s3, ...store.rootKeys },
    });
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
      config === undefined
    ) {
      throw new Error('the world is not ready');
    }
    const audit = pg;
    const store = objects;
    const root = rootStore;
    const settings = config;
    await admin.flushall();
    // A stopped store of a test before: start it again.
    await store.startServer().catch(() => undefined);
    memory.clear();
    await audit.guardOff(DATABASE, (client) => client.query('delete from application_file'));
    const baseline = await withAdmin(audit, DATABASE, async (c) => {
      const result = await c.query<{ id: string }>(
        'select coalesce(max(id), 0)::text as id from audit_event',
      );
      return result.rows[0]?.id ?? '0';
    });
    const prefix = `test-${randomUUID()}`;
    const log = new LogCapture();
    const connection = new Redis(own.url, { maxRetriesPerRequest: null });
    const printQueue = new Queue(QUEUES.filePrint, { connection, prefix });
    const sweepQueue = new Queue(QUEUES.filePrintSweep, { connection, prefix });
    const running: RunningWorker = await startWorker(settings, {
      prefix,
      schedule: false,
      logStream: log,
      fileStore,
      telemetry,
    });
    closers.push(
      () => running.close(),
      () => printQueue.close(),
      () => sweepQueue.close(),
      () => connection.quit(),
    );
    const sql = async <R extends object>(
      run: (client: pg.Client) => Promise<{ rows: R[] }>,
    ): Promise<R[]> => withAdmin(audit, DATABASE, async (c) => (await run(c)).rows);

    world = {
      config: settings,
      prefix,
      log,
      memory,
      store,
      printQueue,
      sweepQueue,
      async checkedFile(slot, bytes, options = {}) {
        const key = newObjectKey(DRIVE);
        await root.put(key, bytes, 'image/jpeg');
        const candidateId = options.candidateId ?? `cand-${randomUUID().slice(0, 8)}`;
        const uploadId = key.slice(-26);
        const state = options.state ?? 'checked';
        const printState = options.printState ?? 'none';
        const printKey = printState === 'made' ? `print/${DRIVE}/${uploadId}` : null;
        const rows = await audit.guardOff(DATABASE, (client) =>
          client.query<{ id: string }>(
            "insert into application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, issued_at, checked_at, print_key, print_size_bytes, print_sha256, print_state) values ($1, $2, $3, $4, 'image/jpeg', $5, $6, 1, $7, now(), now(), $8, $9, $10, $11) returning id::text as id",
            [
              candidateId,
              uploadId,
              slot,
              key,
              bytes.length,
              sha(bytes),
              state,
              printKey,
              printKey === null ? null : 100,
              printKey === null ? null : sha(bytes),
              printState,
            ],
          ),
        );
        return { id: rows.rows[0]?.id ?? '', key, candidateId };
      },
      async setState(id, state) {
        await audit.guardOff(DATABASE, (client) =>
          client.query('update application_file set state = $2 where id = $1::bigint', [id, state]),
        );
      },
      async setDriveState(state) {
        await audit.guardOff('prb_central', (client) =>
          client.query('update drive_database set state = $2 where drive_code = $1', [
            DRIVE,
            state,
          ]),
        );
      },
      rootPut: (key, bytes) => root.put(key, bytes, 'image/jpeg'),
      async addPrintJob(fileId, options = {}) {
        const job = await printQueue.add(
          FILE_JOBS.printCopy,
          { driveCode: DRIVE, fileId },
          {
            jobId: options.jobId ?? `test-${randomUUID()}`,
            attempts: options.attempts ?? 5,
            backoff: options.backoff ?? { type: 'exponential', delay: 20 },
            removeOnComplete: false,
            removeOnFail: false,
          },
        );
        return job.id ?? '';
      },
      async addSweepJob() {
        const job = await sweepQueue.add(
          FILE_JOBS.sweep,
          {},
          { jobId: `sweep-${randomUUID()}`, attempts: 1 },
        );
        return job.id ?? '';
      },
      async waitForJob(queue, jobId) {
        let found: { state: string; attemptsMade: number } | undefined;
        await until(async () => {
          const state = await queue.getJobState(jobId);
          if (state !== 'completed' && state !== 'failed') return false;
          // Fetch the job only after the terminal state is seen: a Job object
          // fetched earlier keeps the attemptsMade it had at that moment.
          const job = await queue.getJob(jobId);
          if (job === undefined) return false;
          found = { state, attemptsMade: job.attemptsMade };
          return true;
        });
        return found ?? { state: 'unknown', attemptsMade: 0 };
      },
      objectAt: (key) => root.read(key, 10_000_000),
      async printObjectCount() {
        const client = new S3Client({
          endpoint: store.endpoint,
          region: store.region,
          credentials: store.rootKeys,
          forcePathStyle: true,
        });
        try {
          let count = 0;
          let token: string | undefined;
          do {
            const page = await client.send(
              new ListObjectsV2Command({
                Bucket: store.filesBucket,
                Prefix: 'print/',
                ContinuationToken: token,
              }),
            );
            count += page.KeyCount ?? 0;
            token = page.NextContinuationToken;
          } while (token !== undefined);
          return count;
        } finally {
          client.destroy();
        }
      },
      async fileRow(id) {
        const rows = await sql<FileRow>((c) =>
          c.query(
            'select id::text as id, candidate_id, slot, object_key, sha256, state, print_key, print_size_bytes, print_sha256, print_state from application_file where id = $1::bigint',
            [id],
          ),
        );
        const row = rows[0];
        if (row === undefined) throw new Error('no row');
        return row;
      },
      events: () =>
        sql<EventRow>((c) =>
          c.query(
            "select action, actor_id, actor_role, host(ip) as ip, object_type, object_id, new_value, request_id from audit_event where id > $1::bigint and action like 'application.file_print%' order by id",
            [baseline],
          ),
        ),
      lines: () => log.parsed(),
      until,
      async expectNoFileSecret() {
        const rows = await sql<FileRow>((c) =>
          c.query(
            'select id::text as id, candidate_id, slot, object_key, sha256, state, print_key, print_size_bytes, print_sha256, print_state from application_file',
          ),
        );
        const secrets = rows.flatMap((r) =>
          [r.object_key, r.sha256, r.print_key, r.print_sha256].filter(
            (v): v is string => v !== null,
          ),
        );
        const spans = JSON.stringify(
          memory.spans.map((s) => ({ name: s.name, attributes: s.attributes })),
        );
        for (const text of [log.text, spans]) {
          for (const secret of secrets) expect(text).not.toContain(secret);
          expect(text).not.toContain('files/');
          expect(text).not.toContain('print/');
          expect(text).not.toContain('X-Amz-');
          expect(text).not.toContain(store.endpoint);
        }
      },
    };
  });

  afterEach(async () => {
    await world?.expectNoFileSecret();
    for (const close of closers.splice(0).reverse()) await close();
  });

  return () => {
    if (world === undefined) throw new Error('no world');
    return world;
  };
}
