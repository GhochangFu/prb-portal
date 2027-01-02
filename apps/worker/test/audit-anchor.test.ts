// The queue audit-anchor of the worker (design 14.4, hourly anchor, R1-41): the job audit-anchor
// on its own queue, its hourly scheduler (minute 5 of each IST hour), 1 job at a time, the
// unknown_job rule, the clean error of a failed job, a BullMQ retry, 2 workers at the same time,
// the login of the database sessions, and no secret in any output. The job function is tested in
// packages/audit/test; these tests run it through Redis and the worker. Each test has a new BullMQ
// prefix (a new, empty queue) and a new bucket (a locked object cannot be removed).
//
// The names of the job and of the queue are exports of @prb/audit (decision D10 of the item plan):
// apps/worker/src/queues.ts cannot change now.
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
  S3Client,
  type ObjectVersion,
} from '@aws-sdk/client-s3';
import {
  AUDIT_ANCHOR_JOB,
  AUDIT_ANCHOR_QUEUE,
  createS3AuditStore,
  readAnchorObject,
  type AuditAnchorEntry,
  type AuditChainCheckEntry,
  type AuditStore,
  type AuditTable,
} from '@prb/audit';
import {
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  driveDb,
  startAuditWorld,
  withAdmin,
  type AuditWorld,
} from '@prb/test-world';
import {
  notifyTestEnv,
  startObjectStore,
  startRedis,
  type StartedObjectStore,
  type StartedService,
} from '@prb/testing';
import { Queue, QueueEvents, getNextMillis, type Job, type JobsOptions } from 'bullmq';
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
// The secrets that no output may hold. The S3 keys are made at run time by startObjectStore().
const secrets = (): string[] => [
  s3.workerKeys.secretAccessKey,
  s3.workerKeys.accessKeyId,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  'postgres://',
];
const JOB_TIMEOUT = 45_000;
// After a restart, the S3 store can take about 20 to 35 s before the first job completes.
const RESTART_TIMEOUT = 90_000;
// The options of a job of the scheduler: 5 attempts, the first retry after 1 minute.
const RETRY: JobsOptions = { attempts: 5, backoff: { type: 'exponential', delay: 60_000 } };
// pino levels.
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

// --- the worker settings, the workers and the queues

async function newBucket(lock = true): Promise<string> {
  buckets += 1;
  const bucket = `prb-anchor-test-${String(buckets)}`;
  await root.send(
    new CreateBucketCommand(
      lock ? { Bucket: bucket, ObjectLockEnabledForBucket: true } : { Bucket: bucket },
    ),
  );
  return bucket;
}

// The worker environment: the app login on prb_central, the Redis of the test and the S3 store
// with the worker keys.
function workerEnv(bucket: string): NodeJS.ProcessEnv {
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
  };
}

// The S3 store of the bucket with the worker keys (as the store of the settings).
function realStore(bucket: string): AuditStore {
  return createS3AuditStore({
    bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    accessKeyId: s3.workerKeys.accessKeyId,
    secretAccessKey: s3.workerKeys.secretAccessKey,
  });
}

interface Setup {
  bucket: string;
  config: WorkerConfig;
  queue: Queue; // the queue audit
  events: QueueEvents;
  linkQueue: Queue; // the queue audit-link
  linkEvents: QueueEvents;
  anchorQueue: Queue; // the queue audit-anchor
  anchorEvents: QueueEvents;
  log: LogCapture;
}

// The workers (each with the same settings, Redis and prefix), the 3 audit queues and their
// events. All workers write to the same log capture.
async function setup(
  options: {
    bucket?: string;
    workers?: number;
    // 'default': the worker option is not given (the default of the worker).
    schedule?: boolean | 'default';
    store?: AuditStore;
  } = {},
): Promise<Setup> {
  const bucket = options.bucket ?? (await newBucket());
  const config = loadWorkerConfig(workerEnv(bucket));
  const prefix = `test-${randomUUID()}`;
  const log = new LogCapture();
  const workerOptions: WorkerOptions = {
    prefix,
    ...(options.schedule === 'default' ? {} : { schedule: options.schedule ?? false }),
    logStream: log,
    ...(options.store === undefined ? {} : { store: options.store }),
  };
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  const queue = new Queue(QUEUES.audit, { connection, prefix });
  const linkQueue = new Queue(QUEUES.auditLink, { connection, prefix });
  const anchorQueue = new Queue(AUDIT_ANCHOR_QUEUE, { connection, prefix });
  const events = new QueueEvents(QUEUES.audit, { connection: { url: redis.url }, prefix });
  const linkEvents = new QueueEvents(QUEUES.auditLink, { connection: { url: redis.url }, prefix });
  const anchorEvents = new QueueEvents(AUDIT_ANCHOR_QUEUE, {
    connection: { url: redis.url },
    prefix,
  });
  closers.push(
    () => connection.quit(),
    () => queue.close(),
    () => linkQueue.close(),
    () => anchorQueue.close(),
    () => events.close(),
    () => linkEvents.close(),
    () => anchorEvents.close(),
  );
  await Promise.all([
    events.waitUntilReady(),
    linkEvents.waitUntilReady(),
    anchorEvents.waitUntilReady(),
  ]);
  const workers = await Promise.all(
    Array.from({ length: options.workers ?? 1 }, () => startWorker(config, workerOptions)),
  );
  closers.push(...workers.map((worker) => () => worker.close()));
  return { bucket, config, queue, events, linkQueue, linkEvents, anchorQueue, anchorEvents, log };
}

// Adds 1 audit-anchor job and waits until it completes.
async function runAnchor(setup_: Setup): Promise<{ entries: AuditAnchorEntry[] }> {
  const job = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {});
  const result = (await job.waitUntilFinished(setup_.anchorEvents, JOB_TIMEOUT)) as
    { entries: AuditAnchorEntry[] } | undefined;
  expect(result, `the result of the anchor job ${String(job.id)}`).toBeDefined();
  return result ?? { entries: [] };
}

function failedLines(log: LogCapture, job?: string): LogLine[] {
  return log
    .parsed()
    .filter((line) => line.event === 'audit_job_failed' && (job === undefined || line.job === job));
}

async function waitFor<T>(
  read: () => T | undefined | Promise<T | undefined>,
  what: string,
): Promise<T> {
  const deadline = Date.now() + JOB_TIMEOUT;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timeout: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function expectNoSecret(texts: readonly string[]): void {
  texts.forEach((text, index) => {
    // A text that is not a string is a defect of the test: the message tells which text.
    expect(text, `text ${String(index)} of the recorded texts`).toBeTypeOf('string');
    for (const secret of secrets()) expect(text).not.toContain(secret);
  });
}

// The fields of a log line without its time.
function withoutTime(line: LogLine): LogLine {
  return Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'time'));
}

// The reads of a queue that delayedJob uses.
type JobReads = Pick<Queue, 'getJob' | 'getJobState'>;

// The job after its first failed attempt, when it waits in the delayed set for its retry. The
// helper reads the state first. BullMQ writes the failedReason, the stack trace and the state
// delayed in 1 script. Thus a read of the job after the state delayed has the failedReason. A
// read of the job before the state can come from before the failure. The job stays delayed for
// the backoff of 60 s.
async function delayedJob(queue: JobReads, id: string | undefined): Promise<Job> {
  const jobId = id ?? '';
  return waitFor(async () => {
    if ((await queue.getJobState(jobId)) !== 'delayed') return undefined;
    return queue.getJob(jobId);
  }, 'the delayed retry');
}

// The failedReason and the stack trace of a failed job, as BullMQ keeps them in Redis. A failed
// job has both: the message tells which field of which job is missing.
function storedError(job: Job): string[] {
  const name = `job ${String(job.id)} (${job.name})`;
  expect(job.failedReason, `the failedReason of ${name}`).toBeTypeOf('string');
  const stack = job.stacktrace ?? [];
  expect(stack.length, `the lines of the stack trace of ${name}`).toBeGreaterThan(0);
  stack.forEach((line, index) => {
    expect(line, `line ${String(index)} of the stack trace of ${name}`).toBeTypeOf('string');
  });
  return [job.failedReason, ...stack];
}

// --- the databases and the bucket

interface Last {
  seq: string | null;
  hash: string | null;
}

// The seq and the hash of the last linked row of each table of each database, as admin. The order
// is by the column t.seq (bigint), not by the text alias seq ('9' sorts after '11').
async function lastLinkedRows(): Promise<Map<string, Last>> {
  const found = new Map<string, Last>();
  for (const database of DATABASES) {
    await withAdmin(world, database, async (admin) => {
      for (const table of TABLES) {
        const result =
          table === 'audit_event'
            ? await admin.query<Last>(
                'select t.seq::text as seq, t.hash from audit_event t where t.seq is not null order by t.seq desc limit 1',
              )
            : await admin.query<Last>(
                'select t.seq::text as seq, t.hash from audit_change t where t.seq is not null order by t.seq desc limit 1',
              );
        found.set(`${database}/${table}`, result.rows[0] ?? { seq: null, hash: null });
      }
    });
  }
  return found;
}

// The entries of a run that anchored each table at its last linked seq.
function anchoredEntries(last: Map<string, Last>): AuditAnchorEntry[] {
  return DATABASES.flatMap((database) =>
    TABLES.map((table) => {
      const seq = last.get(`${database}/${table}`)?.seq ?? null;
      return { database, table, status: 'anchored', seq: seq === null ? null : Number(seq) };
    }),
  );
}

async function allVersions(
  bucket: string,
): Promise<{ versions: ObjectVersion[]; markers: number }> {
  const listed = await root.send(new ListObjectVersionsCommand({ Bucket: bucket }));
  expect(listed.IsTruncated ?? false).toBe(false);
  return { versions: listed.Versions ?? [], markers: listed.DeleteMarkers?.length ?? 0 };
}

async function bytesOf(bucket: string, version: ObjectVersion): Promise<Uint8Array> {
  const got = await root.send(
    new GetObjectCommand({ Bucket: bucket, Key: version.Key, VersionId: version.VersionId }),
  );
  return (await got.Body?.transformToByteArray()) ?? new Uint8Array();
}

// The keys of the bucket under audit-anchor/: each has 1 version, and each anchor of each object
// is a true anchor (the seq and the hash of the last linked row of its table).
async function expectTrueAnchorObjects(bucket: string, objects: number): Promise<void> {
  const { versions, markers } = await allVersions(bucket);
  expect(markers).toBe(0);
  const anchorVersions = versions.filter((version) => version.Key?.startsWith('audit-anchor/'));
  expect(anchorVersions).toHaveLength(objects);
  expect(new Set(anchorVersions.map((version) => version.Key)).size).toBe(objects);
  const last = await lastLinkedRows();
  const expected = DATABASES.flatMap((database) =>
    TABLES.map((table) => {
      const row = last.get(`${database}/${table}`);
      return row === undefined || row.seq === null
        ? { database, table, kind: 'empty' }
        : { database, table, kind: 'point', seq: row.seq, hash: row.hash };
    }),
  );
  for (const version of anchorVersions) {
    const anchors = readAnchorObject(await bytesOf(bucket, version));
    expect(
      anchors?.map((anchor) => ({
        ...anchor,
        ...(anchor.kind === 'empty' || anchor.seq === null ? {} : { seq: anchor.seq.toString() }),
      })),
    ).toEqual(expected);
  }
}

// --- the source files

async function sourceFiles(dir: string): Promise<string[]> {
  const path = fileURLToPath(new URL(dir, import.meta.url));
  const entries = await readdir(path, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`);
}

describe('the queue audit-anchor of the worker', () => {
  it('TC-R1-41-38 two workers register the scheduler audit-anchor 1 time', async () => {
    await world.stateA();
    const { queue, linkQueue, anchorQueue } = await setup({ workers: 2, schedule: 'default' });

    const schedulers = await anchorQueue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(schedulers[0]).toMatchObject({
      key: 'audit-anchor',
      name: 'audit-anchor',
      pattern: '5 * * * *',
      tz: 'Asia/Kolkata',
    });
    expect(schedulers[0]?.template?.opts).toEqual({
      attempts: 5,
      backoff: { type: 'exponential', delay: 60_000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
      // A scheduled job starts its own trace (R1-40, planner decision P10).
      telemetry: { omitContext: true },
    });
    // The next run: in less than 1 hour, at minute 5 of an IST hour (UTC minute 35).
    const next = schedulers[0]?.next ?? Number.NaN;
    expect(next - Date.now()).toBeGreaterThan(0);
    expect(next - Date.now()).toBeLessThanOrEqual(3_600_000);
    expect(new Date(next).getUTCMinutes()).toBe(35);
    expect(new Date(next).getUTCSeconds()).toBe(0);
    expect(new Date(next).getUTCMilliseconds()).toBe(0);
    // The other audit schedulers are as in TC-R1-03-66.
    expect((await queue.getJobSchedulers()).map((s) => s.key).sort()).toEqual([
      'audit-chain-check',
      'audit-daily-copy',
    ]);
    expect((await linkQueue.getJobSchedulers()).map((s) => s.key)).toEqual(['audit-link']);
  });

  it('TC-R1-41-38 (no schedule) schedule: false registers no scheduler audit-anchor', async () => {
    const { anchorQueue } = await setup({ schedule: false });

    expect(await anchorQueue.getJobSchedulers()).toEqual([]);
  });

  it('TC-R1-41-39 an audit-anchor job completes while a long job of the queue audit runs, and the worker runs 1 anchor job at a time', async () => {
    await world.stateA();
    const bucket = await newBucket();
    const real = realStore(bucket);
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let waiting = false;
    // The chain check waits in the listing of the daily copies (prefix audit/) until the test
    // releases it. The anchor job does not list.
    const store: AuditStore = {
      ...real,
      listOldest: async (prefix) => {
        if (prefix.startsWith('audit/')) {
          waiting = true;
          await gate;
        }
        return real.listOldest(prefix);
      },
    };
    const setup_ = await setup({ bucket, store });
    const last = await lastLinkedRows();
    const check = await setup_.queue.add(AUDIT_JOBS.chainCheck, {});
    try {
      await waitFor(() => (waiting ? true : undefined), 'the chain check waits on the store');

      const result = await runAnchor(setup_);

      expect(result).toEqual({ entries: anchoredEntries(last) });
      expect(await check.getState()).toBe('active');
    } finally {
      release();
    }
    const checked = (await check.waitUntilFinished(setup_.events, JOB_TIMEOUT)) as {
      entries: AuditChainCheckEntry[];
    };
    expect(checked.entries.map((entry) => entry.status)).toEqual(Array(6).fill('ok'));

    // 2 anchor jobs at the same time: the second starts after the first ends.
    const jobs = await Promise.all([
      setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}),
      setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}),
    ]);
    for (const job of jobs) await job.waitUntilFinished(setup_.anchorEvents, JOB_TIMEOUT);
    const runs = await Promise.all(jobs.map((job) => setup_.anchorQueue.getJob(job.id ?? '')));
    const times = runs
      .map((job) => [job?.processedOn ?? Number.NaN, job?.finishedOn ?? Number.NaN] as const)
      .sort((a, b) => a[0] - b[0]);
    expect(times[1]?.[0]).toBeGreaterThanOrEqual(times[0]?.[1] ?? Number.POSITIVE_INFINITY);
  });

  it('TC-R1-41-40 a job with an unknown name or on the wrong queue fails with unknown_job', async () => {
    const setup_ = await setup();
    const cases = [
      [setup_.anchorQueue, setup_.anchorEvents, 'audit-anchors'],
      [setup_.anchorQueue, setup_.anchorEvents, AUDIT_JOBS.link],
      [setup_.queue, setup_.events, AUDIT_ANCHOR_JOB],
      [setup_.linkQueue, setup_.linkEvents, AUDIT_ANCHOR_JOB],
    ] as const;

    for (const [queue, events, name] of cases) {
      const job = await queue.add(name, {});
      await expect(job.waitUntilFinished(events, JOB_TIMEOUT), name).rejects.toThrow('unknown_job');
      const failed = await queue.getJob(job.id ?? '');
      expect(failed?.failedReason, name).toBe('unknown_job');
    }
    const { versions, markers } = await allVersions(setup_.bucket);
    expect(versions.filter((version) => version.Key?.startsWith('audit-anchor/'))).toEqual([]);
    expect(markers).toBe(0);
  });

  it('TC-R1-41-41 the error of a failed anchor job is clean', async () => {
    const bucket = await newBucket();
    const real = realStore(bucket);
    const message = [
      'put failed postgres://prb_app:',
      APP_PASSWORD,
      '@db:5432/prb_central key ',
      s3.workerKeys.secretAccessKey,
    ].join('');
    const store: AuditStore = {
      ...real,
      put: () =>
        Promise.reject(Object.assign(new Error(message), { code: 'XAmzContentSHA256Mismatch' })),
    };
    await world.stateA();
    const setup_ = await setup({ bucket, store });

    const added = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
    const lines = await waitFor(() => {
      const found = failedLines(setup_.log, AUDIT_ANCHOR_JOB);
      return found.length > 0 ? found : undefined;
    }, 'audit_job_failed');
    const job = await delayedJob(setup_.anchorQueue, added.id);

    expect(job.failedReason).toBe('XAmzContentSHA256Mismatch');
    expect(job.attemptsMade).toBe(1);
    // The retry waits for the first exponential backoff: 60 s after the failed attempt.
    expect(job.delay).toBe(60_000);
    const stored = storedError(job);
    expectNoSecret([...stored, setup_.log.text]);
    expect(lines.map(withoutTime)).toEqual([
      {
        level: ERROR,
        service: 'worker',
        event: 'audit_job_failed',
        job: 'audit-anchor',
        attempt: 1,
        errorName: 'Error',
        errorCode: 'XAmzContentSHA256Mismatch',
        msg: 'audit job failed',
      },
    ]);
  });

  it('TC-R1-41-42 the pattern 5 * * * * in Asia/Kolkata gives minute 5 of each IST hour', () => {
    const next = (at: string): string =>
      new Date(
        getNextMillis(Date.parse(at), { pattern: '5 * * * *', tz: 'Asia/Kolkata' }) ?? Number.NaN,
      ).toISOString();

    expect(next('2026-12-07T10:04:59.999+05:30')).toBe('2026-12-07T04:35:00.000Z');
    expect(next('2026-12-07T10:05:00.000+05:30')).toBe('2026-12-07T05:35:00.000Z');
    expect(next('2026-12-07T23:05:00.001+05:30')).toBe('2026-12-07T18:35:00.000Z');
    expect(next('2026-12-31T23:59:59.999+05:30')).toBe('2026-12-31T18:35:00.000Z');
  });

  it('TC-R1-41-08 (worker) a bucket without Object Lock fails the job, and BullMQ keeps it for a retry', async () => {
    await world.stateA();
    const bucket = await newBucket(false);
    const setup_ = await setup({ bucket });

    const added = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
    const job = await delayedJob(setup_.anchorQueue, added.id);

    expect(job.failedReason).toBe('bucket_not_write_once');
    expect(job.attemptsMade).toBe(1);
    expect(await allVersions(bucket)).toEqual({ versions: [], markers: 0 });
  });

  it('TC-R1-41-09 (worker) BullMQ tries the anchor job again when the store does not answer', async () => {
    await world.stateA();
    const setup_ = await setup();
    const last = await lastLinkedRows();
    let stopped = true;
    await s3.stopServer();
    try {
      const added = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
      const lines = await waitFor(() => {
        const found = failedLines(setup_.log, AUDIT_ANCHOR_JOB);
        return found.length > 0 ? found : undefined;
      }, 'the first failed attempt');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        level: ERROR,
        service: 'worker',
        event: 'audit_job_failed',
        job: 'audit-anchor',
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

      await s3.startServer();
      stopped = false;
      const job = await delayedJob(setup_.anchorQueue, added.id);
      await job.promote();

      expect(await job.waitUntilFinished(setup_.anchorEvents, RESTART_TIMEOUT)).toEqual({
        entries: anchoredEntries(last),
      });
      await expectTrueAnchorObjects(setup_.bucket, 1);
    } finally {
      if (stopped) await s3.startServer();
    }
  }, 120_000);

  // Owner review of #35, repair F1: a run that put its object does not fail, so BullMQ does not
  // try it again and does not put a second object.
  it('TC-R1-41-51 (worker) an anchor job with a failed table completes on its first attempt with 1 object', async () => {
    await world.stateA();
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('revoke select on audit_event from prb_app'),
    );
    const setup_ = await setup();

    const added = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
    const result = (await added.waitUntilFinished(setup_.anchorEvents, JOB_TIMEOUT)) as {
      entries: AuditAnchorEntry[];
    };

    expect(result.entries.filter((entry) => entry.status !== 'anchored')).toEqual([
      { database: DRIVE_A, table: 'audit_event', status: 'failed', seq: null },
    ]);
    const job = await setup_.anchorQueue.getJob(added.id ?? '');
    expect(job).toBeDefined();
    expect(await job?.getState()).toBe('completed');
    expect(job?.attemptsStarted).toBe(1);
    expect(failedLines(setup_.log)).toEqual([]);
    const { versions, markers } = await allVersions(setup_.bucket);
    expect(markers).toBe(0);
    expect(versions.filter((version) => version.Key?.startsWith('audit-anchor/'))).toHaveLength(1);
  });

  it('TC-R1-41-22 (worker) 2 workers run 2 anchor jobs at the same time', async () => {
    await world.stateA();
    const setup_ = await setup({ workers: 2 });

    const jobs = await Promise.all([
      setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}),
      setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}),
    ]);
    const results = await Promise.all(
      jobs.map((job) => job.waitUntilFinished(setup_.anchorEvents, JOB_TIMEOUT)),
    );

    const last = await lastLinkedRows();
    for (const result of results) expect(result).toEqual({ entries: anchoredEntries(last) });
    await expectTrueAnchorObjects(setup_.bucket, 2);
    expect(failedLines(setup_.log)).toEqual([]);
    expect(setup_.log.text).not.toContain('40P01');
    expect(setup_.log.text).not.toMatch(/\b40001\b/);
    const check = await setup_.queue.add(AUDIT_JOBS.chainCheck, {});
    const checked = (await check.waitUntilFinished(setup_.events, JOB_TIMEOUT)) as {
      entries: AuditChainCheckEntry[];
    };
    expect(checked.entries.map((entry) => [entry.database, entry.table, entry.status])).toEqual(
      DATABASES.flatMap((database) => TABLES.map((table) => [database, table, 'ok'])),
    );
  });

  it('TC-R1-41-18 the anchor job uses only the login prb_app and needs no new setting', async () => {
    await world.stateA();
    const setup_ = await setup();
    const admin = await world.admin('postgres');
    // A lock on audit_change of drive_a holds the anchor job in its read, so that the sampler sees
    // its sessions. The session of the lock is left out of the samples.
    const locker = await world.admin(DRIVE_A);
    const lockerPid = (await locker.query<{ pid: number }>('select pg_backend_pid() as pid'))
      .rows[0]?.pid;
    const sessions: { usename: string | null; datname: string | null }[] = [];
    let seen = 0;
    // The other client sessions of the server, without this one and the lock. The health check of
    // the container (pg_isready every 250 ms) connects to the container's own database: its
    // sessions are left out.
    const others = async () => {
      const result = await admin.query<{
        usename: string | null;
        datname: string | null;
        wait_event_type: string | null;
      }>(
        "select usename, datname, wait_event_type from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid() and pid <> $2 and datname is distinct from $1 and usename is not null",
        [world.containerDatabase, lockerPid],
      );
      return result.rows;
    };
    let sampling = true;
    let waitsOnLock = false;
    const sample = async (): Promise<void> => {
      while (sampling) {
        const rows = await others();
        if (rows.some((row) => row.wait_event_type === 'Lock')) waitsOnLock = true;
        sessions.push(...rows.map(({ usename, datname }) => ({ usename, datname })));
        seen += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    let sampler: Promise<void> | undefined;
    let locked = false;
    try {
      // The sessions of the earlier steps of the test have ended.
      const deadline = Date.now() + 5000;
      while ((await others()).length > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(await others()).toEqual([]);
      await locker.query('begin');
      await locker.query('lock table audit_change in access exclusive mode');
      locked = true;
      sampler = sample();
      const job = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {});
      await waitFor(() => (waitsOnLock ? true : undefined), 'the anchor job waits on the lock');
      await locker.query('rollback');
      locked = false;
      await job.waitUntilFinished(setup_.anchorEvents, JOB_TIMEOUT);
    } finally {
      if (locked) await locker.query('rollback');
      sampling = false;
      await sampler;
      await locker.end();
      await admin.end();
    }

    expect(seen).toBeGreaterThan(1);
    expect(sessions.length).toBeGreaterThan(0);
    for (const session of sessions) expect(session).toMatchObject({ usename: 'prb_app' });

    // The settings: only the central URL holds the app password, and no new audit setting.
    const { centralDatabaseUrl, ...otherSettings } = setup_.config;
    expect(centralDatabaseUrl).toContain(APP_PASSWORD);
    expect(JSON.stringify(otherSettings)).not.toContain(APP_PASSWORD);
    const all = JSON.stringify(setup_.config);
    for (const login of ['prb_migrator', 'prb_owner', 'prb_read']) {
      expect(all).not.toContain(login);
    }
    // R1-43: AUDIT_CHECK_WINDOW_DAYS is a setting of the chain check (optional, default 7).
    expect(Object.keys(setup_.config.audit).sort()).toEqual([
      'checkWindowDays',
      'linkIntervalSeconds',
      'retentionDays',
      's3',
      'unlinkedMaxAgeMinutes',
    ]);

    // The rights of prb_app and prb_read on the audit tables and on audit_chain_check.
    const privileges = [
      'SELECT',
      'INSERT',
      'UPDATE',
      'DELETE',
      'TRUNCATE',
      'REFERENCES',
      'TRIGGER',
    ];
    const tablesOf = (database: string): string[] =>
      database === CENTRAL ? [...TABLES, 'audit_chain_check'] : [...TABLES];
    for (const database of DATABASES) {
      const rights = await withAdmin(world, database, async (client) => {
        const result = await client.query<{ role: string; t: string; p: string; has: boolean }>(
          'select r.role, t.t, p.p, pg_catalog.has_table_privilege(r.role, t.t, p.p) as has from unnest($1::text[]) as r(role), unnest($2::text[]) as t(t), unnest($3::text[]) as p(p)',
          [['prb_app', 'prb_read'], tablesOf(database), privileges],
        );
        return result.rows;
      });
      expect(rights).toHaveLength(2 * tablesOf(database).length * privileges.length);
      for (const right of rights) {
        const expected = right.role === 'prb_app' && ['SELECT', 'INSERT'].includes(right.p);
        expect(right.has, `${database} ${right.role} ${right.t} ${right.p}`).toBe(expected);
      }
    }
  });

  // TC-R1-41-15 (worker) does its own jobs (item gate of the owner review, round 3, nit 2): it
  // passes when it runs alone.
  it('TC-R1-41-15 (worker) no log line, job result or failedReason of the anchor jobs has a secret', async () => {
    const texts: string[] = [];
    const lines: string[] = [];
    await world.stateA();

    // (1) A normal job, (2) a job with a failed table and a job with an unknown name.
    const normal = await setup();
    texts.push(JSON.stringify(await runAnchor(normal)));
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('revoke select on audit_event from prb_app'),
    );
    const failedTable = await runAnchor(normal);
    expect(failedTable.entries.filter((entry) => entry.status === 'failed')).toHaveLength(1);
    texts.push(JSON.stringify(failedTable));
    await withAdmin(world, DRIVE_A, (admin) =>
      admin.query('grant select on audit_event to prb_app'),
    );
    const unknown = await normal.anchorQueue.add('audit-anchors', {});
    await expect(unknown.waitUntilFinished(normal.anchorEvents, JOB_TIMEOUT)).rejects.toThrow(
      'unknown_job',
    );
    const unknownJob = await normal.anchorQueue.getJob(unknown.id ?? '');
    expect(unknownJob).toBeDefined();
    if (unknownJob !== undefined) texts.push(...storedError(unknownJob));

    // (5) A store whose put fails with a message that holds the secrets.
    const bucket = await newBucket();
    const real = realStore(bucket);
    const message = [
      'put failed postgres://prb_app:',
      APP_PASSWORD,
      '@db:5432/prb_central key ',
      s3.workerKeys.secretAccessKey,
    ].join('');
    const failing = await setup({
      bucket,
      store: {
        ...real,
        put: () =>
          Promise.reject(Object.assign(new Error(message), { code: 'XAmzContentSHA256Mismatch' })),
      },
    });
    const put = await failing.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
    texts.push(...storedError(await delayedJob(failing.anchorQueue, put.id)));

    // (6) A bucket without Object Lock.
    const unlocked = await setup({ bucket: await newBucket(false) });
    const check = await unlocked.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
    texts.push(...storedError(await delayedJob(unlocked.anchorQueue, check.id)));

    for (const setup_ of [normal, failing, unlocked]) {
      texts.push(setup_.log.text);
      lines.push(...setup_.log.lines);
    }
    // The jobs gave each kind of line: a run, a failed table, a failed job, a failed store check.
    const events = lines.map((line) => (JSON.parse(line) as LogLine).event);
    for (const event of [
      'audit_anchor_run',
      'audit_table_failed',
      'audit_job_failed',
      'audit_store_check_failed',
    ]) {
      expect(events, event).toContain(event);
    }
    expect(texts.join('\n')).toContain('unknown_job');
    expectNoSecret(texts);
    for (const line of lines) {
      expect(line).not.toContain('audit-anchor/');
      expect(line).not.toMatch(/[0-9a-f]{64}/);
    }

    // No source file of the worker has an S3 key or a URL with a user and a password.
    const files = await sourceFiles('../src/');
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      expect(text, file).not.toMatch(/:\/\/[^\s/:@'"`]+:[^\s/@'"`]+@/);
      expect(text, file).not.toContain(s3.workerKeys.secretAccessKey);
    }
  }, 120_000);

  // CI of main at fac0638: TC-R1-41-15 (worker) found a failedReason that was undefined. BullMQ
  // writes the failedReason, the stack trace and the state delayed in 1 script (moveToDelayed).
  // A copy of the job that was read before that script has no failedReason, also when the state
  // that is read after it is delayed. This test makes that order of the reads each time.
  it('TC-R1-41-15 (delayed job) the helper delayedJob gives the error of the failed attempt, also when the attempt fails between 2 reads', async () => {
    await world.stateA();
    const bucket = await newBucket();
    const real = realStore(bucket);
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let putStarted = false;
    // The put waits until the test releases it, then fails.
    const store: AuditStore = {
      ...real,
      put: async () => {
        putStarted = true;
        await gate;
        throw Object.assign(new Error('put failed'), { code: 'XAmzContentSHA256Mismatch' });
      },
    };
    const setup_ = await setup({ bucket, store });
    // If the test fails before the reads, the put must end: the close of the worker waits for it.
    closers.push(() => {
      release();
      return Promise.resolve();
    });
    const added = await setup_.anchorQueue.add(AUDIT_ANCHOR_JOB, {}, RETRY);
    await waitFor(() => (putStarted ? true : undefined), 'the put of the anchor job starts');
    const queue = setup_.anchorQueue;
    // The test reads the job while the attempt runs. Then the attempt fails, and the read returns
    // only when the job is delayed. A read of the state also lets the attempt continue.
    const reads: JobReads = {
      getJob: async (id: string) => {
        const job = await queue.getJob(id);
        release();
        await waitFor(
          async () => ((await queue.getJobState(id)) === 'delayed' ? true : undefined),
          'the job is delayed',
        );
        return job;
      },
      getJobState: async (id: string) => {
        const state = await queue.getJobState(id);
        release();
        return state;
      },
    };

    const job = await delayedJob(reads, added.id);

    expect(job.failedReason).toBe('XAmzContentSHA256Mismatch');
    expect(job.attemptsMade).toBe(1);
    expect(storedError(job)[0]).toBe('XAmzContentSHA256Mismatch');
  });
});
