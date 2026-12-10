// R1-39: the worker uses the Redis of REDIS_QUEUE_URL for all queues and all job schedulers
// (design §15). The Redis of REDIS_URL gets no key from the worker. RA is the Redis of REDIS_URL,
// RQ the Redis of REDIS_QUEUE_URL and RB a third Redis (TC-R1-39-38). Each test has a new BullMQ
// prefix P and starts with FLUSHALL on the 3 servers.
import { randomBytes } from 'node:crypto';
import { AUDIT_ANCHOR_QUEUE } from '@prb/audit';
import { startAuditWorld, type AuditWorld } from '@prb/test-world';
import { notifyTestEnv, startOwnRedis, type OwnRedis } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWorkerConfig, type WorkerConfig } from '../src/config.js';
import { QUEUES } from '../src/queues.js';
import { startWorker, type RunningWorker } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const JOB_TIMEOUT = 10_000;
// The 6 job schedulers of the worker, by queue (TC-R1-39-16).
const SCHEDULERS: Record<string, string[]> = {
  [QUEUES.audit]: ['audit-chain-check', 'audit-daily-copy'],
  [QUEUES.auditLink]: ['audit-link'],
  [AUDIT_ANCHOR_QUEUE]: ['audit-anchor'],
  [QUEUES.summaryCopy]: ['summary-copy'],
  [QUEUES.driveStatistics]: ['drive-statistics'],
};

let ra: OwnRedis;
let rq: OwnRedis;
let rb: OwnRedis;
let world: AuditWorld;
const admins = new Map<OwnRedis, Redis>();
const closers: (() => Promise<unknown>)[] = [];
let prefix: string;

beforeAll(async () => {
  [ra, rq, rb, world] = await Promise.all([
    startOwnRedis(),
    startOwnRedis(),
    startOwnRedis(),
    startAuditWorld(),
  ]);
  await world.stateA();
  for (const own of [ra, rq, rb]) admins.set(own, new Redis(own.url));
});

afterAll(async () => {
  for (const admin of admins.values()) admin.disconnect();
  await Promise.all([ra.stop(), rq.stop(), rb.stop(), world.stop()]);
});

beforeEach(async () => {
  prefix = `t39-${randomBytes(4).toString('hex')}`;
  await Promise.all([...admins.values()].map((admin) => admin.flushall()));
});

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

function admin(own: OwnRedis): Redis {
  const client = admins.get(own);
  if (client === undefined) throw new Error('no admin client');
  return client;
}

// The worker environment of notify-world.ts (settings), with the 2 Redis URLs.
function config(redisUrl: string, redisQueueUrl: string | undefined): WorkerConfig {
  return loadWorkerConfig({
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: world.appUrl,
    REDIS_URL: redisUrl,
    ...(redisQueueUrl === undefined ? {} : { REDIS_QUEUE_URL: redisQueueUrl }),
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
  });
}

async function start(c: WorkerConfig, log = new LogCapture()): Promise<RunningWorker> {
  const worker = await startWorker(c, { prefix, schedule: true, logStream: log });
  closers.unshift(() => worker.close());
  return worker;
}

// A queue of the test on a Redis, with the prefix P.
function queueOn(own: OwnRedis, name: string): Queue {
  const queue = new Queue(name, { connection: { url: own.url }, prefix });
  closers.push(() => queue.close());
  return queue;
}

// Adds 1 job system.ping on the queue `system` of the Redis and gives its result.
async function ping(own: OwnRedis, jobId?: string): Promise<unknown> {
  const queue = queueOn(own, QUEUES.system);
  const events = new QueueEvents(QUEUES.system, { connection: { url: own.url }, prefix });
  closers.push(() => events.close());
  await events.waitUntilReady();
  const job = await queue.add('system.ping', {}, jobId === undefined ? {} : { jobId });
  return job.waitUntilFinished(events, JOB_TIMEOUT);
}

// The scheduler keys of each queue of SCHEDULERS on the Redis.
async function schedulersOn(own: OwnRedis): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  for (const name of Object.keys(SCHEDULERS)) {
    const schedulers = await queueOn(own, name).getJobSchedulers();
    result[name] = schedulers.map((s) => s.key).sort();
  }
  return result;
}

async function keysOf(own: OwnRedis, pattern: string): Promise<string[]> {
  return admin(own).keys(pattern);
}

// Resolves with the value, or rejects after ms milliseconds.
async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${what}: more than ${String(ms)} ms`));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe('the worker and the queue Redis (R1-39)', () => {
  it('TC-R1-39-16 all queues and the 6 schedulers are on the queue Redis', async () => {
    await within(start(config(ra.url, rq.url)), 30_000, 'startWorker');
    expect(await admin(ra).dbsize()).toBe(0);

    expect(await ping(rq)).toEqual({ pong: true });

    expect(await schedulersOn(rq)).toEqual(SCHEDULERS);
    expect(await admin(ra).dbsize()).toBe(0);
  });

  it('TC-R1-39-17 the worker starts with no Redis on REDIS_URL', async () => {
    const log = new LogCapture();
    const started = Date.now();
    await within(start(config('redis://127.0.0.1:1', rq.url), log), 10_000, 'startWorker');
    expect(Date.now() - started).toBeLessThanOrEqual(10_000);

    expect(await ping(rq)).toEqual({ pong: true });

    expect(log.parsed().filter((line) => Number(line.level) >= 50)).toEqual([]);
  });

  it('TC-R1-39-18 an empty REDIS_QUEUE_URL keeps the queues on REDIS_URL', async () => {
    await within(start(config(ra.url, '')), 30_000, 'startWorker');

    expect(await ping(ra)).toEqual({ pong: true });

    expect(await schedulersOn(ra)).toEqual(SCHEDULERS);
    expect(await admin(rq).dbsize()).toBe(0);
  });

  it('TC-R1-39-38 2 workers and a repeated start give each scheduler 1 time', async () => {
    const w1 = config(ra.url, rq.url);
    const w2 = config(rb.url, rq.url);
    const first = await within(startWorker(w1, { prefix, schedule: true }), 30_000, 'W1');
    await within(start(w2), 30_000, 'W2');
    await first.close();
    await within(start(w1), 30_000, 'W1 again');

    const queue = queueOn(rq, QUEUES.system);
    const events = new QueueEvents(QUEUES.system, { connection: { url: rq.url }, prefix });
    closers.push(() => events.close());
    await events.waitUntilReady();
    const one = await queue.add('system.ping', {}, { jobId: 'ping-39-1' });
    const two = await queue.add('system.ping', {}, { jobId: 'ping-39-1' });
    expect(two.id).toBe(one.id);
    expect(await one.waitUntilFinished(events, JOB_TIMEOUT)).toEqual({ pong: true });
    expect((await queue.getJobs()).filter((job) => job.id === 'ping-39-1')).toHaveLength(1);

    expect(await schedulersOn(rq)).toEqual(SCHEDULERS);
    expect(await keysOf(ra, `${prefix}:*`)).toEqual([]);
    expect(await keysOf(rb, `${prefix}:*`)).toEqual([]);
  });
});
