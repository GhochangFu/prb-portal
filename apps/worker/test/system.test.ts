import { randomUUID } from 'node:crypto';
import { loadDocumentsConfig } from '@prb/documents';
import { loadNotifyConfig } from '@prb/notify';
import { notifyTestEnv, startRedis, type StartedService } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { WorkerConfig } from '../src/config.js';
import { startWorker } from '../src/worker.js';
import { QUEUES } from '../src/queues.js';

let redis: StartedService;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  redis = await startRedis();
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
  await redis.stop();
});

// The audit settings are fake: these tests start the worker without the audit and summary
// schedules, and add no audit or summary job.
function config(): WorkerConfig {
  return {
    nodeEnv: 'test',
    apiGroup: 'candidate',
    port: 0,
    centralDatabaseUrl: 'postgres://u:p@localhost:5432/prb_central',
    redisUrl: redis.url,
    redisQueueUrl: redis.url,
    logLevel: 'error',
    trustProxyHops: 0,
    audit: {
      s3: {
        bucket: 'prb-audit-test',
        endpoint: 'http://127.0.0.1:9',
        region: 'ap-south-1',
        accessKeyId: undefined,
        secretAccessKey: undefined,
      },
      retentionDays: 3650,
      linkIntervalSeconds: 60,
      unlinkedMaxAgeMinutes: 60,
      checkWindowDays: 7,
    },
    summary: { copyIntervalSeconds: 5, batchSize: 1000 },
    notify: loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() }),
    files: null,
    documents: loadDocumentsConfig({}),
    telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  };
}

// A worker, a queue and queue events with a new prefix, so each test has a new, empty queue.
async function setup() {
  const prefix = `test-${randomUUID()}`;
  const worker = await startWorker(config(), { prefix, schedule: false });
  const connection = new Redis(redis.url, { maxRetriesPerRequest: null });
  const queue = new Queue(QUEUES.system, { connection, prefix });
  const events = new QueueEvents(QUEUES.system, { connection: { url: redis.url }, prefix });
  await events.waitUntilReady();
  closers.push(
    () => worker.close(),
    () => events.close(),
    () => queue.close(),
    () => connection.quit(),
  );
  return { queue, events };
}

describe('worker', () => {
  it('TC-R1-01-30 processes a ping job', async () => {
    expect(QUEUES.system).toBe('system');
    const { queue, events } = await setup();
    const job = await queue.add('system.ping', {});
    expect(await job.waitUntilFinished(events, 10_000)).toEqual({ pong: true });
  });

  it('TC-R1-01-31 runs a job one time when it is added 2 times with the same job ID', async () => {
    const { queue, events } = await setup();
    const first = await queue.add('system.ping', {}, { jobId: 'ping-dup-1' });
    const second = await queue.add('system.ping', {}, { jobId: 'ping-dup-1' });
    expect(first.id).toBe('ping-dup-1');
    expect(second.id).toBe('ping-dup-1');
    await first.waitUntilFinished(events, 10_000);
    const counts = await queue.getJobCounts();
    expect(counts.completed).toBe(1);
    expect(counts.failed).toBe(0);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(1);
  });

  it('TC-R1-01-32 fails an unknown job and continues with the next job', async () => {
    const { queue, events } = await setup();
    const bad = await queue.add('system.unknown', {});
    await expect(bad.waitUntilFinished(events, 10_000)).rejects.toThrow('unknown_job');
    const failed = await queue.getJob(bad.id ?? '');
    expect(await failed?.getState()).toBe('failed');
    expect(failed?.failedReason).toBe('unknown_job');
    const ping = await queue.add('system.ping', {});
    expect(await ping.waitUntilFinished(events, 10_000)).toEqual({ pong: true });
  });
});
