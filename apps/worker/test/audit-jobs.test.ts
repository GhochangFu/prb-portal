// The audit queues of the worker (design 14.3, 14.4): the job audit-link on the queue audit-link,
// the jobs audit-chain-check and audit-daily-copy on the queue audit, their schedule, 2 workers at
// the same time, a BullMQ retry, the login of the database sessions, and no secret in any output. The job functions are tested in
// packages/audit/test; these tests run them through Redis and the worker. Each test has a new
// BullMQ prefix (a new, empty queue) and a new bucket (a locked object cannot be removed).
//
// BullMQ runs the first job of an `every` scheduler at once. So the tests that count linked rows
// or copies start the workers without the schedule (schedule: false) and add each job by hand.
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
  type ObjectVersion,
} from '@aws-sdk/client-s3';
import {
  auditHash,
  checkAuditChain,
  createS3AuditStore,
  parseAuditLine,
  type AuditChainCheckEntry,
  type AuditCopyEntry,
  type AuditLinkEntry,
  type AuditStore,
  type AuditTable,
} from '@prb/audit';
import {
  APP,
  APP_PASSWORD,
  CTX1,
  MIGRATOR,
  MIGRATOR_PASSWORD,
  driveDb,
  seedLinkedRows,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
} from '@prb/test-world';
import {
  notifyTestEnv,
  startObjectStore,
  startRedis,
  type StartedObjectStore,
  type StartedService,
} from '@prb/testing';
import type { SummaryHooks } from '@prb/summary';
import { Queue, QueueEvents, type Job, type JobsOptions } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig, type WorkerConfig } from '../src/config.js';
import { AUDIT_JOBS, QUEUES } from '../src/queues.js';
import { startWorker, type WorkerOptions } from '../src/worker.js';
import { LogCapture, type LogLine } from './log-capture.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');
const DRIVE_B = driveDb('drive_b');
const DATABASES = [CENTRAL, DRIVE_A, DRIVE_B];
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
// The secrets that no output may hold. The S3 key is made at run time by startObjectStore().
const secrets = (): string[] => [
  s3.workerKeys.secretAccessKey,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  'postgres://',
];
// The day and the clock of TC-R1-03-67: the copy of 2026-12-06 is made at 01:00 IST of the next day.
const D = '2026-12-06';
const CLOCK = '2026-12-07T01:00:00+05:30';
const ON_D = '2026-12-06T10:00:00+05:30';
const JOB_TIMEOUT = 45_000;
// The queue of the link job (finding G4: a long job of the queue audit must not stop the link).
const LINK_QUEUE = 'audit-link';
// After a restart, the S3 store can take about 20 to 35 s before the first copy completes.
const RESTART_TIMEOUT = 90_000;
// pino levels.
const INFO = 30;
const ERROR = 50;

let redis: StartedService;
let world: AuditWorld;
let s3: StartedObjectStore;
let root: S3Client;
let buckets = 0;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  [redis, world, s3] = await Promise.all([startRedis(), startAuditWorld(), startObjectStore()]);
  root = new S3Client({
    endpoint: s3.endpoint,
    region: s3.region,
    credentials: s3.rootKeys,
    forcePathStyle: true,
  });
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
  root.destroy();
  await Promise.all([redis.stop(), s3.stop(), world.stop()]);
});

// --- the worker settings, the workers and the queue

async function newBucket(): Promise<string> {
  buckets += 1;
  const bucket = `prb-audit-test-${String(buckets)}`;
  await root.send(new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }));
  return bucket;
}

// The worker environment: the app login on prb_central, the Redis of the test and the S3 store
// with the worker keys.
function workerEnv(bucket: string, changes: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: world.appUrl,
    REDIS_URL: redis.url,
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: bucket,
    AUDIT_S3_ENDPOINT: s3.endpoint,
    AUDIT_S3_REGION: s3.region,
    AUDIT_S3_ACCESS_KEY_ID: s3.workerKeys.accessKeyId,
    AUDIT_S3_SECRET_ACCESS_KEY: s3.workerKeys.secretAccessKey,
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
    ...changes,
  };
}

interface Setup {
  config: WorkerConfig;
  queue: Queue; // the queue audit
  events: QueueEvents;
  linkQueue: Queue; // the queue audit-link
  linkEvents: QueueEvents;
  log: LogCapture;
}

// The workers (each with the same settings, Redis and prefix), the queues `audit` and
// `audit-link` and their events. All workers write to the same log capture. `before` runs on the
// queue `audit` before the workers start.
async function setup(
  options: {
    bucket?: string;
    workers?: number;
    // 'default': the worker option is not given (the default of the worker).
    schedule?: boolean | 'default';
    now?: () => Date;
    store?: AuditStore;
    env?: Record<string, string>;
    summaryHooks?: SummaryHooks;
    before?: (queue: Queue) => Promise<unknown>;
  } = {},
): Promise<Setup> {
  const bucket = options.bucket ?? (await newBucket());
  const config = loadWorkerConfig(workerEnv(bucket, options.env));
  const prefix = `test-${randomUUID()}`;
  const log = new LogCapture();
  const workerOptions: WorkerOptions = {
    prefix,
    ...(options.schedule === 'default' ? {} : { schedule: options.schedule ?? false }),
    logStream: log,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.store === undefined ? {} : { store: options.store }),
    ...(options.summaryHooks === undefined ? {} : { summaryHooks: options.summaryHooks }),
  };
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  const queue = new Queue(QUEUES.audit, { connection, prefix });
  const linkQueue = new Queue(LINK_QUEUE, { connection, prefix });
  const events = new QueueEvents(QUEUES.audit, { connection: { url: redis.url }, prefix });
  const linkEvents = new QueueEvents(LINK_QUEUE, { connection: { url: redis.url }, prefix });
  closers.push(
    () => connection.quit(),
    () => queue.close(),
    () => linkQueue.close(),
    () => events.close(),
    () => linkEvents.close(),
  );
  await Promise.all([events.waitUntilReady(), linkEvents.waitUntilReady()]);
  if (options.before !== undefined) await options.before(queue);
  const workers = await Promise.all(
    Array.from({ length: options.workers ?? 1 }, () => startWorker(config, workerOptions)),
  );
  closers.push(...workers.map((worker) => () => worker.close()));
  return { config, queue, events, linkQueue, linkEvents, log };
}

// The queue of a job and its events: audit-link on the queue audit-link, the other jobs on the
// queue audit.
function queueOf(setup: Setup, name: string): { queue: Queue; events: QueueEvents } {
  return name === AUDIT_JOBS.link
    ? { queue: setup.linkQueue, events: setup.linkEvents }
    : { queue: setup.queue, events: setup.events };
}

// Adds the job and waits until it completes. The result is the return value of the job function.
// `data`: the job data (R1-43: { full: true } runs the chain check without the window).
async function runJob(
  setup: Setup,
  name: string,
  opts: JobsOptions = {},
  data: Record<string, unknown> = {},
): Promise<unknown> {
  const { queue, events } = queueOf(setup, name);
  const job = await queue.add(name, data, opts);
  return job.waitUntilFinished(events, JOB_TIMEOUT);
}

// Adds the jobs at the same time and waits until each completes.
async function runJobsTogether(setup: Setup, names: readonly string[]): Promise<unknown[]> {
  const jobs = await Promise.all(names.map((name) => queueOf(setup, name).queue.add(name, {})));
  return Promise.all(
    jobs.map((job) => job.waitUntilFinished(queueOf(setup, job.name).events, JOB_TIMEOUT)),
  );
}

// The first job of the queue with this name that is completed or failed.
async function firstFinished(queue: Queue, name: string): Promise<Job> {
  const deadline = Date.now() + JOB_TIMEOUT;
  for (;;) {
    const jobs: Job[] = await queue.getJobs(['completed', 'failed']);
    const found = jobs.find((job) => job.name === name);
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`no finished job ${name}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function linesAt(log: LogCapture, level: number): LogLine[] {
  return log.parsed().filter((line) => line.level === level);
}

function failedLines(log: LogCapture, job?: string): LogLine[] {
  return log
    .parsed()
    .filter((line) => line.event === 'audit_job_failed' && (job === undefined || line.job === job));
}

async function waitFor<T>(read: () => T | undefined, what: string): Promise<T> {
  const deadline = Date.now() + JOB_TIMEOUT;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timeout: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function expectNoSecret(texts: readonly string[]): void {
  for (const text of texts) {
    for (const secret of secrets()) expect(text).not.toContain(secret);
  }
}

function clock(at: string): () => Date {
  return () => new Date(at);
}

// --- the databases

// Direct inserts as prb_app: the database sets the id and the stamps, the link columns are null.
async function addUnlinked(database: string, changes: number, events: number): Promise<string[]> {
  return withLogin(world, APP, database, async (client) => {
    const ids: string[] = [];
    if (changes > 0) {
      const result = await client.query<{ id: string }>(
        "insert into audit_change (table_name, operation) select 'application', 'INSERT' from pg_catalog.generate_series(1, $1::int) returning id::text as id",
        [changes],
      );
      ids.push(...result.rows.map((row) => row.id));
    }
    if (events > 0) {
      await client.query(
        "insert into audit_event (actor_role, action) select 'system', 'test.x' from pg_catalog.generate_series(1, $1::int)",
        [events],
      );
    }
    return ids;
  });
}

// Rows of the registry, inserted as prb_migrator (as TC-R1-02-31).
async function registryRows(rows: readonly (readonly [code: string, state: string])[]) {
  await withLogin(world, MIGRATOR, CENTRAL, async (client) => {
    for (const [code, state] of rows) {
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, driveDb(code), state],
      );
    }
  });
}

// State A, then both audit tables and audit_copy of each database and audit_chain_check empty
// (guard off), so that each test starts from the same numbers.
async function emptyState(): Promise<void> {
  await world.stateA();
  for (const database of DATABASES) {
    await world.guardOff(database, (admin) =>
      admin.query('truncate audit_event, audit_change, audit_copy'),
    );
  }
  await world.guardOff(CENTRAL, (admin) => admin.query('truncate audit_chain_check'));
}

function seedValues(table: AuditTable, seq: number): Record<string, unknown> {
  const actor = { actor_id: CTX1.actorId, actor_role: CTX1.actorRole, reason: 'seed' };
  if (table === 'audit_event') {
    return {
      ...actor,
      action: CTX1.action,
      object_type: 'application',
      object_id: `A-${String(seq)}`,
    };
  }
  return {
    ...actor,
    table_name: 'application',
    operation: 'UPDATE',
    row_key: { id: seq },
    new_row: { id: seq, payment_state: 'paid' },
  };
}

// The state of TC-R1-03-67: 3 linked audit_event rows and 5 linked audit_change rows of drive_a,
// linked on the day D.
async function state67(): Promise<void> {
  await emptyState();
  for (const [table, n] of [
    ['audit_event', 3],
    ['audit_change', 5],
  ] as const) {
    await seedLinkedRows(
      world,
      DRIVE_A,
      table,
      Array.from({ length: n }, (_, i) => ({
        seq: i + 1,
        linkedAt: ON_D,
        values: seedValues(table, i + 1),
      })),
      (line) => auditHash(parseAuditLine(line)),
    );
  }
}

async function count(database: string, statement: 'copy' | 'check'): Promise<number> {
  return withAdmin(world, database, async (admin) => {
    const result =
      statement === 'copy'
        ? await admin.query<{ n: number }>('select count(*)::int as n from audit_copy')
        : await admin.query<{ n: number }>('select count(*)::int as n from audit_chain_check');
    return result.rows[0]?.n ?? -1;
  });
}

// The audit_copy rows of the database as (table, day).
async function copyRows(database: string): Promise<string[][]> {
  return withAdmin(world, database, async (admin) => {
    const result = await admin.query<{ table_name: string; day: string }>(
      "select table_name, pg_catalog.to_char(day, 'YYYY-MM-DD') as day from audit_copy order by table_name, day",
    );
    return result.rows.map((row) => [row.table_name, row.day]);
  });
}

// --- the bucket

async function allVersions(bucket: string): Promise<ObjectVersion[]> {
  const listed = await root.send(new ListObjectVersionsCommand({ Bucket: bucket }));
  expect(listed.IsTruncated ?? false).toBe(false);
  return listed.Versions ?? [];
}

async function bytesOf(bucket: string, version: ObjectVersion): Promise<string> {
  const got = await root.send(
    new GetObjectCommand({ Bucket: bucket, Key: version.Key, VersionId: version.VersionId }),
  );
  return Buffer.from((await got.Body?.transformToByteArray()) ?? []).toString('utf8');
}

// --- expected results

function linked(database: string, event: number, change: number): AuditLinkEntry[] {
  return [
    { database, table: 'audit_event', status: 'linked', linked: event },
    { database, table: 'audit_change', status: 'linked', linked: change },
  ];
}

function skipped(database: string): AuditLinkEntry[] {
  return TABLES.map((table) => ({ database, table, status: 'skipped' }));
}

function copiedOn(day: string): AuditCopyEntry[] {
  return DATABASES.flatMap((database) =>
    TABLES.map((table) => ({ database, table, day, status: 'copied' as const })),
  );
}

function expectAllOk(result: unknown): AuditChainCheckEntry[] {
  const { entries } = result as { entries: AuditChainCheckEntry[] };
  expect(entries.map((entry) => [entry.database, entry.table])).toEqual(
    DATABASES.flatMap((database) => TABLES.map((table) => [database, table])),
  );
  for (const entry of entries) expect(entry.status, `${entry.database} ${entry.table}`).toBe('ok');
  return entries;
}

// --- the source files

async function sourceFiles(dir: string): Promise<string[]> {
  const path = fileURLToPath(new URL(dir, import.meta.url));
  const entries = await readdir(path, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`);
}

describe('the audit queues of the worker', () => {
  it('TC-R1-03-107 the worker registers audit-link each 60000 ms on the queue audit-link and runs it', async () => {
    await world.stateA();
    await registryRows([
      ['drive_c1', 'creating'],
      ['drive_f1', 'failed'],
    ]);
    await withAdmin(world, 'postgres', async (client) => {
      await client.query('create database prb_drive_drive_c1 owner prb_owner');
      await client.query('create database prb_drive_drive_f1 owner prb_owner');
    });
    await addUnlinked(CENTRAL, 2, 1);
    await addUnlinked(DRIVE_A, 3, 1);
    await addUnlinked(DRIVE_B, 4, 1);

    // No AUDIT_LINK_INTERVAL_SECONDS: the default 60 s.
    // The default of the worker: the schedulers are registered.
    // The statistics job starts at the same time and writes 1 audited row of prb_central for each
    // drive. It waits until the link job ends, so that the count of the link job is always the same.
    let release = (): void => undefined;
    const linkEnded = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { queue, linkQueue, log } = await setup({
      schedule: 'default',
      summaryHooks: {
        afterDriveRead: ({ job }) => (job === 'drive-statistics' ? linkEnded : Promise.resolve()),
      },
    });
    // The closers run in the reverse order: the release comes before the close of the worker.
    closers.push(() => {
      release();
      return Promise.resolve();
    });

    expect(QUEUES).toEqual({
      system: 'system',
      audit: 'audit',
      auditLink: LINK_QUEUE,
      summaryCopy: 'summary-copy',
      driveStatistics: 'drive-statistics',
      summaryRebuild: 'summary-rebuild',
      notification: 'notification',
      duplicateCheck: 'duplicate-check',
      holdCheck: 'hold-check',
      filePrint: 'file-print',
      filePrintSweep: 'file-print-sweep',
      documents: 'documents',
      documentsSweep: 'documents-sweep',
      draftDocuments: 'draft-documents',
      driveAlert: 'drive-alert',
    });
    const schedulers = await linkQueue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(schedulers[0]).toMatchObject({
      key: 'audit-link',
      name: 'audit-link',
      every: 60_000,
    });
    expect((await queue.getJobSchedulers()).map((s) => s.key)).not.toContain(AUDIT_JOBS.link);
    // The first job of the scheduler runs at once.
    const job = await firstFinished(linkQueue, AUDIT_JOBS.link);
    release();
    expect(job.failedReason).toBeUndefined();
    // prb_central / audit_change links 4 rows: the 2 registry inserts add 2 unlinked rows.
    expect(job.returnvalue).toEqual({
      entries: [
        ...linked(CENTRAL, 1, 4),
        ...linked(DRIVE_A, 1, 3),
        ...linked(DRIVE_B, 1, 4),
        ...skipped(driveDb('drive_c1')),
        ...skipped(driveDb('drive_f1')),
      ],
    });
    // The default schedule also starts the summary jobs (R1-04): only the lines of the audit jobs.
    const infos = linesAt(log, INFO).filter((line) => String(line.event).startsWith('audit_'));
    expect(infos).toHaveLength(1);
    expect(infos[0]).toMatchObject({ service: 'worker', event: 'audit_link_run', linked: 14 });
    expect(linesAt(log, ERROR)).toEqual([]);
    expectNoSecret([log.text, JSON.stringify(job.returnvalue)]);
  });

  it('TC-R1-03-107 (unknown job) a job of the queue audit with an unknown name fails with unknown_job', async () => {
    const setup_ = await setup();
    const job = await setup_.queue.add('audit-unknown', {});

    await expect(job.waitUntilFinished(setup_.events, JOB_TIMEOUT)).rejects.toThrow('unknown_job');

    const failed = await setup_.queue.getJob(job.id ?? '');
    expect(failed?.failedReason).toBe('unknown_job');
    const lines = await waitFor(() => {
      const found = failedLines(setup_.log);
      return found.length > 0 ? found : undefined;
    }, 'audit_job_failed');
    expect(lines).toEqual([
      {
        level: ERROR,
        time: expect.any(Number) as unknown,
        service: 'worker',
        event: 'audit_job_failed',
        job: 'audit-unknown',
        attempt: 1,
        errorName: 'Error',
        msg: 'audit job failed',
      },
    ]);
  });

  // Finding G4: each queue runs only its own jobs. A job of the other queue fails as an unknown
  // job, and the failure of each worker gives the same audit_job_failed line.
  it('TC-R1-03-107 (wrong queue) a job on the wrong audit queue fails with unknown_job', async () => {
    const setup_ = await setup();
    const cases = [
      [setup_.queue, setup_.events, AUDIT_JOBS.link],
      [setup_.linkQueue, setup_.linkEvents, AUDIT_JOBS.dailyCopy],
      [setup_.linkQueue, setup_.linkEvents, AUDIT_JOBS.chainCheck],
      [setup_.linkQueue, setup_.linkEvents, 'audit-unknown'],
    ] as const;

    for (const [queue, events, name] of cases) {
      const job = await queue.add(name, {});
      await expect(job.waitUntilFinished(events, JOB_TIMEOUT), name).rejects.toThrow('unknown_job');
      expect((await queue.getJob(job.id ?? ''))?.failedReason, name).toBe('unknown_job');
    }
    const lines = await waitFor(() => {
      const found = failedLines(setup_.log);
      return found.length === cases.length ? found : undefined;
    }, 'audit_job_failed lines');
    const fields = (line: LogLine): LogLine =>
      Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'time'));
    expect(lines.map(fields)).toEqual(
      cases.map(([, , name]) => ({
        level: ERROR,
        service: 'worker',
        event: 'audit_job_failed',
        job: name,
        attempt: 1,
        errorName: 'Error',
        msg: 'audit job failed',
      })),
    );
  });

  it('TC-R1-03-56 the job audit-chain-check of the queue audit completes', async () => {
    await world.stateA();
    const before = await count(CENTRAL, 'check');
    const setup_ = await setup();

    const result = await runJob(setup_, AUDIT_JOBS.chainCheck);

    const entries = expectAllOk(result);
    expect(await count(CENTRAL, 'check')).toBe(before + entries.length);
    const rows = await withAdmin(world, CENTRAL, async (admin) => {
      const found = await admin.query<{
        database_name: string;
        table_name: string;
        status: string;
      }>('select database_name, table_name, status from audit_chain_check order by id');
      return found.rows;
    });
    expect(rows.slice(before)).toEqual(
      entries.map((entry) => ({
        database_name: entry.database,
        table_name: entry.table,
        status: 'ok',
      })),
    );
    expect(linesAt(setup_.log, INFO)).toEqual([
      expect.objectContaining({ event: 'audit_chain_check_run', ok: 6, broken: 0 }),
    ]);
  });

  it('TC-R1-03-56 (store) the job audit-chain-check compares with the copies in the store of the settings', async () => {
    await world.stateA();
    const bucket = await newBucket();
    // A manifest key that is not the key of a day: a copy_mismatch of drive_a / audit_event, found
    // only with the store.
    await root.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: `audit/${DRIVE_A}/audit_event/other.manifest.json`,
        Body: '{}',
        ChecksumAlgorithm: 'SHA256',
      }),
    );
    const setup_ = await setup({ bucket });

    // R1-43: the windowed check lists only the day prefixes of the window, so the key that is not
    // the key of a day is found by the full check (decision D16: the job data { full: true }).
    const { entries } = (await runJob(setup_, AUDIT_JOBS.chainCheck, {}, { full: true })) as {
      entries: AuditChainCheckEntry[];
    };

    expect(
      entries.map((entry) => [entry.database, entry.table, entry.status, entry.reason]),
    ).toEqual(
      DATABASES.flatMap((database) =>
        TABLES.map((table) =>
          database === DRIVE_A && table === 'audit_event'
            ? [database, table, 'broken', 'copy_mismatch']
            : [database, table, 'ok', null],
        ),
      ),
    );
  });

  it('TC-R1-03-66 two workers register each scheduler 1 time, and 2 chain checks at the same time both complete', async () => {
    await world.stateA();
    const bucket = await newBucket();
    const setup_ = await setup({ bucket, workers: 2, schedule: true });

    const schedulers = await setup_.queue.getJobSchedulers();
    const byKey = [...schedulers].sort((a, b) => a.key.localeCompare(b.key));
    expect(byKey.map((s) => s.key)).toEqual(['audit-chain-check', 'audit-daily-copy']);
    const linkSchedulers = await setup_.linkQueue.getJobSchedulers();
    expect(linkSchedulers.map((s) => s.key)).toEqual(['audit-link']);
    const template = { opts: { attempts: 5, backoff: { type: 'exponential', delay: 60_000 } } };
    expect(byKey[0]).toMatchObject({
      name: 'audit-chain-check',
      pattern: '0 2 * * *',
      tz: 'Asia/Kolkata',
      template,
    });
    expect(byKey[1]).toMatchObject({
      name: 'audit-daily-copy',
      pattern: '0 1 * * *',
      tz: 'Asia/Kolkata',
      template,
    });
    expect(linkSchedulers[0]).toMatchObject({ name: 'audit-link', every: 60_000, template });

    const results = await runJobsTogether(setup_, [AUDIT_JOBS.chainCheck, AUDIT_JOBS.chainCheck]);

    for (const result of results) expectAllOk(result);
    expect(setup_.log.text).not.toContain('40P01');
    expect(failedLines(setup_.log)).toEqual([]);
  });

  // Finding G2: audit-link runs each 60 s. Without a limit, Redis keeps each finished job for ever.
  it('TC-R1-03-66 (finished jobs) the jobs of each scheduler keep only the last 1000 completed and 5000 failed jobs', async () => {
    await world.stateA();
    const { queue, linkQueue } = await setup({
      schedule: true,
      env: { AUDIT_LINK_INTERVAL_SECONDS: '600' },
    });

    const audit = await queue.getJobSchedulers();
    const link = await linkQueue.getJobSchedulers();
    expect(audit.map((s) => s.key).sort()).toEqual(['audit-chain-check', 'audit-daily-copy']);
    expect(link.map((s) => s.key)).toEqual(['audit-link']);
    // every = AUDIT_LINK_INTERVAL_SECONDS x 1000.
    expect(link[0]?.every).toBe(600_000);
    for (const scheduler of [...audit, ...link]) {
      expect(scheduler.template?.opts, scheduler.key).toEqual({
        attempts: 5,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
        // A scheduled job starts its own trace (R1-40, planner decision P10).
        telemetry: { omitContext: true },
      });
    }
  });

  it('TC-R1-03-66 (concurrency) a worker runs 1 audit job at a time', async () => {
    await world.stateA();
    const { queue, events } = await setup();

    const jobs = await Promise.all([
      queue.add(AUDIT_JOBS.chainCheck, {}),
      queue.add(AUDIT_JOBS.chainCheck, {}),
    ]);
    await Promise.all(jobs.map((job) => job.waitUntilFinished(events, JOB_TIMEOUT)));

    const runs = await Promise.all(jobs.map((job) => queue.getJob(job.id ?? '')));
    const times = runs
      .map((job) => [job?.processedOn ?? Number.NaN, job?.finishedOn ?? Number.NaN] as const)
      .sort((a, b) => a[0] - b[0]);
    // The second job starts after the first job ends.
    expect(times[1]?.[0]).toBeGreaterThanOrEqual(times[0]?.[1] ?? Number.POSITIVE_INFINITY);
  });

  // Finding G4: audit-link has its own queue and worker. A long job of the queue audit (here a
  // daily copy whose store check waits until the test releases it) does not stop the link.
  it('TC-R1-03-66 (link queue) an audit-link job completes while a long job of the queue audit runs', async () => {
    await state67();
    await addUnlinked(DRIVE_A, 2, 1);
    const bucket = await newBucket();
    const real = createS3AuditStore({
      bucket,
      endpoint: s3.endpoint,
      region: s3.region,
      accessKeyId: s3.workerKeys.accessKeyId,
      secretAccessKey: s3.workerKeys.secretAccessKey,
    });
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let waiting = false;
    const store: AuditStore = {
      ...real,
      assertWriteOnce: async () => {
        waiting = true;
        await gate;
        await real.assertWriteOnce();
      },
    };
    const setup_ = await setup({ bucket, store, now: clock(CLOCK) });
    const copy = await setup_.queue.add(AUDIT_JOBS.dailyCopy, {});
    try {
      await waitFor(() => (waiting ? true : undefined), 'the daily copy waits on the store');

      const result = (await runJob(setup_, AUDIT_JOBS.link)) as { entries: AuditLinkEntry[] };

      expect(result.entries).toEqual([
        ...linked(CENTRAL, 0, 0),
        ...linked(DRIVE_A, 1, 2),
        ...linked(DRIVE_B, 0, 0),
      ]);
      expect(await copy.getState()).toBe('active');
    } finally {
      release();
    }
    expect(await copy.waitUntilFinished(setup_.events, JOB_TIMEOUT)).toEqual({
      entries: copiedOn(D),
    });
  });

  // Finding G4: an older worker version registered audit-link on the queue audit. That scheduler
  // is removed at start, so the link does not run twice.
  it('TC-R1-03-66 (stale scheduler) a scheduler audit-link on the queue audit is removed at start', async () => {
    await world.stateA();
    const { queue, linkQueue } = await setup({
      schedule: true,
      before: async (audit) => {
        await audit.upsertJobScheduler(
          AUDIT_JOBS.link,
          { every: 60_000, startDate: Date.now() + 60 * 60_000 },
          { name: AUDIT_JOBS.link },
        );
        expect((await audit.getJobSchedulers()).map((s) => s.key)).toEqual(['audit-link']);
      },
    });

    expect((await queue.getJobSchedulers()).map((s) => s.key).sort()).toEqual([
      'audit-chain-check',
      'audit-daily-copy',
    ]);
    expect((await linkQueue.getJobSchedulers()).map((s) => s.key)).toEqual(['audit-link']);
    // The next job of the old scheduler is removed too.
    const jobs = await queue.getJobs(['delayed', 'waiting', 'active']);
    expect(jobs.map((job) => job.name)).not.toContain(AUDIT_JOBS.link);
  });

  it('TC-R1-03-73 two workers copy the same day one time', async () => {
    await state67();
    const bucket = await newBucket();
    const setup_ = await setup({ bucket, workers: 2, now: clock(CLOCK) });

    const results = (await runJobsTogether(setup_, [
      AUDIT_JOBS.dailyCopy,
      AUDIT_JOBS.dailyCopy,
    ])) as { entries: AuditCopyEntry[] }[];

    // 2 objects for each table of each database, each with 1 version.
    const versions = await allVersions(bucket);
    expect(versions).toHaveLength(12);
    expect(new Set(versions.map((version) => version.Key)).size).toBe(12);
    for (const database of DATABASES) {
      expect(await copyRows(database)).toEqual([
        ['audit_change', D],
        ['audit_event', D],
      ]);
      for (const table of TABLES) {
        const found = results.flatMap((result) =>
          result.entries.filter((e) => e.database === database && e.table === table),
        );
        expect(found.map((e) => e.status).sort()).toEqual(['already_copied', 'copied']);
        expect(found.map((e) => e.day)).toEqual([D, D]);
      }
    }
  });

  it('TC-R1-03-75 BullMQ tries again when the storage does not answer', async () => {
    await state67();
    const bucket = await newBucket();
    const setup_ = await setup({ bucket, now: clock(CLOCK) });
    let stopped = true;
    await s3.stopServer();
    try {
      const job = await setup_.queue.add(
        AUDIT_JOBS.dailyCopy,
        {},
        { attempts: 5, backoff: { type: 'fixed', delay: 1000 } },
      );
      // After the first failed attempt the queue is paused, so that the next attempt waits for
      // the store.
      const lines = await waitFor(() => {
        const found = failedLines(setup_.log, AUDIT_JOBS.dailyCopy);
        return found.length > 0 ? found : undefined;
      }, 'the first failed attempt');
      await setup_.queue.pause();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        level: ERROR,
        service: 'worker',
        event: 'audit_job_failed',
        job: 'audit-daily-copy',
        attempt: 1,
      });
      // Only these fields: no message of the error.
      for (const key of Object.keys(lines[0] ?? {})) {
        expect([
          'level',
          'time',
          'service',
          'msg',
          'event',
          'job',
          'attempt',
          'errorName',
          'errorCode',
        ]).toContain(key);
      }
      for (const database of DATABASES) expect(await count(database, 'copy')).toBe(0);

      await s3.startServer();
      stopped = false;
      await setup_.queue.resume();

      expect(await job.waitUntilFinished(setup_.events, RESTART_TIMEOUT)).toEqual({
        entries: copiedOn(D),
      });
      expect(await copyRows(DRIVE_A)).toEqual([
        ['audit_change', D],
        ['audit_event', D],
      ]);
      expect(failedLines(setup_.log, AUDIT_JOBS.dailyCopy)).toHaveLength(1);
      expectNoSecret([setup_.log.text]);
    } finally {
      if (stopped) await s3.startServer();
    }
  }, 120_000);

  it('TC-R1-03-102 two workers link at the same time', async () => {
    await world.stateA();
    const n = await withAdmin(world, DRIVE_A, async (admin) => {
      const result = await admin.query<{ n: number }>(
        'select coalesce(max(seq), 0)::int as n from audit_change',
      );
      return result.rows[0]?.n ?? -1;
    });
    const ids = await addUnlinked(DRIVE_A, 1000, 0);
    const setup_ = await setup({ workers: 2 });

    const results = (await runJobsTogether(setup_, [AUDIT_JOBS.link, AUDIT_JOBS.link])) as {
      entries: AuditLinkEntry[];
    }[];

    const linkedRows = results
      .flatMap((result) => result.entries)
      .filter((e) => e.database === DRIVE_A && e.table === 'audit_change')
      .reduce((sum, e) => sum + (e.linked ?? 0), 0);
    expect(linkedRows).toBe(1000);
    const seqs = await withAdmin(world, DRIVE_A, async (admin) => {
      const result = await admin.query<{ seq: number }>(
        'select seq::int as seq from audit_change where id = any($1::bigint[]) order by seq',
        [ids],
      );
      return result.rows.map((row) => row.seq);
    });
    expect(seqs).toEqual(Array.from({ length: 1000 }, (_, i) => n + 1 + i));
    const check = await checkAuditChain({
      url: world.appUrl,
      database: DRIVE_A,
      table: 'audit_change',
    });
    expect(check.status).toBe('ok');
  });

  it('TC-R1-03-113 the jobs use only the login prb_app, and the settings have only its password', async () => {
    await world.stateA();
    await addUnlinked(DRIVE_A, 5, 2);
    const setup_ = await setup();
    const adminUser = decodeURIComponent(new URL(world.adminUrl).username);
    const adminPassword = decodeURIComponent(new URL(world.adminUrl).password);

    const sessions: { usename: string | null; datname: string | null }[] = [];
    let seen = 0;
    const admin = await world.admin('postgres');
    // The other client sessions of the server, without this one. The health check of the container
    // (pg_isready every 250 ms) connects to the container's own database: its sessions are left out.
    const others = async () => {
      const result = await admin.query<{ usename: string | null; datname: string | null }>(
        "select usename, datname from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid() and datname is distinct from $1 and usename is not null",
        [world.containerDatabase],
      );
      return result.rows;
    };
    // The sessions of the earlier steps of the test have ended.
    const deadline = Date.now() + 5000;
    while ((await others()).length > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(await others()).toEqual([]);
    let sampling = true;
    const sample = async (): Promise<void> => {
      while (sampling) {
        sessions.push(...(await others()));
        seen += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    let sampler: Promise<void> | undefined;
    try {
      sampler = sample();
      const results = await runJobsTogether(setup_, [
        AUDIT_JOBS.link,
        AUDIT_JOBS.chainCheck,
        AUDIT_JOBS.dailyCopy,
      ]);
      expect(results).toHaveLength(3);
    } finally {
      sampling = false;
      await sampler;
      await admin.end();
    }

    expect(seen).toBeGreaterThan(1);
    // The jobs had database sessions, and each was a session of prb_app.
    expect(sessions.length).toBeGreaterThan(0);
    for (const session of sessions) expect(session).toMatchObject({ usename: 'prb_app' });

    const { centralDatabaseUrl, ...otherSettings } = setup_.config;
    expect(centralDatabaseUrl).toContain(APP_PASSWORD);
    const all = JSON.stringify(setup_.config);
    expect(JSON.stringify(otherSettings)).not.toContain(APP_PASSWORD);
    for (const login of ['prb_migrator', 'prb_owner', 'prb_read', MIGRATOR_PASSWORD]) {
      expect(all).not.toContain(login);
    }
    // The superuser of the test server (its name and password can be short words: only as the
    // login of a URL).
    expect(all).not.toContain(`//${adminUser}:`);
    expect(all).not.toContain(`:${adminPassword}@`);
  });

  it('TC-R1-03-79 no object, log line, job result or audit_copy row has a secret, and no source file has one', async () => {
    await state67();
    const bucket = await newBucket();
    const setup_ = await setup({ bucket, now: clock(CLOCK) });
    expect(setup_.config.audit.s3.secretAccessKey).toBe(s3.workerKeys.secretAccessKey);

    const results = [
      await runJob(setup_, AUDIT_JOBS.dailyCopy),
      await runJob(setup_, AUDIT_JOBS.link),
      await runJob(setup_, AUDIT_JOBS.chainCheck),
    ];

    expect((results[0] as { entries: AuditCopyEntry[] }).entries).toEqual(copiedOn(D));
    const texts = [setup_.log.text, ...results.map((result) => JSON.stringify(result))];
    const versions = await allVersions(bucket);
    expect(versions).toHaveLength(12);
    for (const version of versions) texts.push(await bytesOf(bucket, version));
    for (const database of DATABASES) {
      texts.push(
        ...(await withAdmin(world, database, async (admin) => {
          const result = await admin.query<{ line: string }>(
            'select pg_catalog.to_jsonb(c)::text as line from audit_copy c',
          );
          return result.rows.map((row) => row.line);
        })),
      );
    }
    expect(setup_.log.lines.length).toBeGreaterThan(0);
    expectNoSecret(texts);

    // No source file of the worker and of the audit package has an S3 key or a URL with a user
    // and a password.
    const files = [
      ...(await sourceFiles('../src/')),
      ...(await sourceFiles('../../../packages/audit/src/')),
    ];
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      expect(text, file).not.toMatch(/:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@/);
      expect(text, file).not.toContain(s3.workerKeys.secretAccessKey);
    }
  });

  it('TC-R1-03-79 (failed job) the error line of a failed job has the code and the name of the error, never its message', async () => {
    const secretError = Object.assign(
      new Error(
        `postgres://prb_app:${APP_PASSWORD}@db/prb_central ${s3.workerKeys.secretAccessKey}`,
      ),
      { code: 'ECONNREFUSED' },
    );
    const numberCode = Object.assign(
      new Error(`${s3.workerKeys.secretAccessKey} http://u:${APP_PASSWORD}@s3`),
      {
        code: 42,
      },
    );
    let calls = 0;
    const store: AuditStore = {
      assertWriteOnce: () => {
        calls += 1;
        return Promise.reject(calls === 1 ? secretError : numberCode);
      },
      put: () => Promise.reject(new Error('not used')),
      getOldest: () => Promise.reject(new Error('not used')),
      getVersion: () => Promise.reject(new Error('not used')),
      list: () => Promise.reject(new Error('not used')),
      listOldest: () => Promise.reject(new Error('not used')),
    };
    const setup_ = await setup({ store });

    const failedJobs: (Job | undefined)[] = [];
    for (let i = 0; i < 2; i += 1) {
      const job = await setup_.queue.add(AUDIT_JOBS.dailyCopy, {});
      await expect(job.waitUntilFinished(setup_.events, JOB_TIMEOUT)).rejects.toThrow();
      failedJobs.push(await setup_.queue.getJob(job.id ?? ''));
    }
    // Cheap fix 1: failedReason and stacktrace of the job in Redis hold no message of the error.
    const stored = failedJobs.flatMap((job) => [
      job?.failedReason ?? '',
      ...(job?.stacktrace ?? []),
    ]);
    expect(failedJobs.map((job) => job?.failedReason)).toEqual(['ECONNREFUSED', 'Error']);
    expectNoSecret(stored);
    for (const text of stored) expect(text).not.toContain('http://');

    const lines = await waitFor(() => {
      const found = failedLines(setup_.log);
      return found.length === 2 ? found : undefined;
    }, '2 failed lines');
    // The time of a line changes.
    const fields = (line: LogLine): LogLine =>
      Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'time'));
    expect(lines.map(fields)).toEqual([
      {
        level: ERROR,
        service: 'worker',
        event: 'audit_job_failed',
        job: 'audit-daily-copy',
        attempt: 1,
        errorName: 'Error',
        errorCode: 'ECONNREFUSED',
        msg: 'audit job failed',
      },
      {
        level: ERROR,
        service: 'worker',
        event: 'audit_job_failed',
        job: 'audit-daily-copy',
        attempt: 1,
        errorName: 'Error',
        msg: 'audit job failed',
      },
    ]);
    expectNoSecret([setup_.log.text]);
    expect(setup_.log.text).not.toContain('http://');
  });
});
