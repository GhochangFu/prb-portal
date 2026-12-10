// The job spans and the job metric of the worker (R1-40, planner decisions P3 and P4): a job with
// no trace context or with a bad one gets a new root trace, the same job ID 2 times gives 1 job
// span, and the metric prb.worker.job.duration counts by queue, job name and result.
import { randomUUID } from 'node:crypto';
import { SpanKind } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { startTelemetry, withTraceCarrier, type TelemetryMemory } from '@prb/telemetry';
import { notifyTestEnv, startOwnRedis, type OwnRedis } from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.js';
import { QUEUES, SUMMARY_JOBS } from '../src/queues.js';
import { startWorker } from '../src/worker.js';
import { LogCapture } from './log-capture.js';

const OFF = {
  exporter: 'none',
  endpoint: null,
  metricIntervalMs: 60000,
  warnDisabled: false,
} as const;
const telemetry = startTelemetry(OFF, { serviceName: 'prb-worker', exporter: 'memory' });
const memory = telemetry.memory as TelemetryMemory;
const ZERO_TRACE = '0'.repeat(32);

let own: OwnRedis | undefined;
const closers: (() => Promise<unknown>)[] = [];

beforeAll(async () => {
  own = await startOwnRedis();
});

afterAll(async () => {
  await telemetry.shutdown();
  await own?.stop();
});

beforeEach(() => {
  memory.clear();
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

// The worker environment of notify-world.ts. No PostgreSQL: these jobs use no database.
function config() {
  if (own === undefined) throw new Error('no Redis');
  return loadWorkerConfig({
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: 'postgres://prb_app@127.0.0.1:1/prb_central',
    REDIS_URL: own.url,
    LOG_LEVEL: 'info',
    AUDIT_S3_BUCKET: 'prb-audit-test',
    AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
    AUDIT_RETENTION_DAYS: '3650',
    ...notifyTestEnv(),
  });
}

// The worker with the memory handle, and plain queues (no telemetry option) of the test.
async function setup() {
  const c = config();
  const prefix = `t40-${randomUUID().slice(0, 8)}`;
  const log = new LogCapture();
  const worker = await startWorker(c, { prefix, schedule: false, logStream: log, telemetry });
  const connection = new Redis(c.redisQueueUrl, { maxRetriesPerRequest: null });
  const plain = (name: string) => new Queue(name, { connection, prefix });
  const system = plain(QUEUES.system);
  const rebuild = plain(QUEUES.summaryRebuild);
  const events = (name: string) =>
    new QueueEvents(name, { connection: { url: c.redisQueueUrl }, prefix });
  const systemEvents = events(QUEUES.system);
  const rebuildEvents = events(QUEUES.summaryRebuild);
  await Promise.all([systemEvents.waitUntilReady(), rebuildEvents.waitUntilReady()]);
  closers.push(
    () => connection.quit(),
    () => system.close(),
    () => rebuild.close(),
    () => systemEvents.close(),
    () => rebuildEvents.close(),
    () => worker.close(),
  );
  return { prefix, log, connection, system, rebuild, systemEvents, rebuildEvents };
}

function consumers(queue: string): ReadableSpan[] {
  return memory.spans.filter(
    (s) => s.kind === SpanKind.CONSUMER && s.attributes['messaging.destination.name'] === queue,
  );
}

async function until(check: () => boolean, limitMs = 10_000): Promise<void> {
  const end = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > end) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('the job spans of the worker', () => {
  it('TC-R1-40-34 a job with no trace context gets a new root trace', async () => {
    const s = await setup();
    const earlier = telemetry.tracer.startSpan('earlier');
    earlier.end();
    const job = await s.system.add('system.ping', {});
    expect(await job.waitUntilFinished(s.systemEvents, 10_000)).toEqual({ pong: true });
    await until(() => consumers(QUEUES.system).length > 0);
    const spans = consumers(QUEUES.system);
    expect(spans).toHaveLength(1);
    const c = spans[0] as ReadableSpan;
    expect(c.parentSpanContext).toBeUndefined();
    expect(c.spanContext().traceId).not.toBe(earlier.spanContext().traceId);
  });

  it('TC-R1-40-35 a bad trace context does not fail the job', async () => {
    const s = await setup();
    const bad = ['not-a-traceparent', `00-${ZERO_TRACE}-0000000000000000-01`, 'a'.repeat(10000)];
    const jobs = await Promise.all(
      bad.map((metadata) => s.system.add('system.ping', {}, { telemetry: { metadata } })),
    );
    for (const job of jobs) {
      expect(await job.waitUntilFinished(s.systemEvents, 10_000)).toEqual({ pong: true });
    }
    await until(() => consumers(QUEUES.system).length >= 3);
    for (const job of jobs) {
      const spans = consumers(QUEUES.system).filter(
        (span) => span.attributes['bullmq.job.id'] === job.id,
      );
      expect(spans).toHaveLength(1);
      const c = spans[0] as ReadableSpan;
      expect(c.parentSpanContext).toBeUndefined();
      expect(c.spanContext().traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(c.spanContext().traceId).not.toBe(ZERO_TRACE);
    }
    expect(s.log.parsed().filter((line) => Number(line.level) >= 50)).toEqual([]);
  });

  it('TC-R1-40-38 the same job ID 2 times gives 1 CONSUMER span', async () => {
    const s = await setup();
    const bullmq = telemetry.bullmq();
    const queue = new Queue(QUEUES.system, {
      connection: s.connection,
      prefix: s.prefix,
      ...(bullmq === undefined ? {} : { telemetry: bullmq }),
    });
    closers.push(() => queue.close());
    const job = await withTraceCarrier(
      {},
      'test.request',
      async () => {
        const first = await queue.add('system.ping', {}, { jobId: 'ping-40-1' });
        await queue.add('system.ping', {}, { jobId: 'ping-40-1' });
        return first;
      },
      telemetry,
    );
    expect(await job.waitUntilFinished(s.systemEvents, 10_000)).toEqual({ pong: true });
    await until(() => consumers(QUEUES.system).length > 0);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const spans = consumers(QUEUES.system).filter(
      (span) => span.attributes['bullmq.job.id'] === 'ping-40-1',
    );
    expect(spans).toHaveLength(1);
  });

  it('TC-R1-40-52 the job metric counts by queue, job name and result', async () => {
    const s = await setup();
    const pings = [await s.system.add('system.ping', {}), await s.system.add('system.ping', {})];
    const rebuild = await s.rebuild.add(SUMMARY_JOBS.rebuild, {});
    for (const job of pings) {
      expect(await job.waitUntilFinished(s.systemEvents, 10_000)).toEqual({ pong: true });
    }
    await expect(rebuild.waitUntilFinished(s.rebuildEvents, 10_000)).rejects.toThrow();
    await until(
      () => consumers(QUEUES.system).length >= 2 && consumers(QUEUES.summaryRebuild).length >= 1,
    );
    const points = (await memory.points()).filter(
      (p) => p.service === 'prb-worker' && p.metric === 'prb.worker.job.duration',
    );
    const count = (queue: string, name: string, result: string): number | undefined =>
      points.find(
        (p) =>
          p.attributes['prb.queue'] === queue &&
          p.attributes['prb.job.name'] === name &&
          p.attributes['prb.job.result'] === result,
      )?.count;
    expect(count('system', 'system.ping', 'completed')).toBe(2);
    expect(count('summary-rebuild', 'summary-rebuild', 'failed')).toBe(1);
    const ids = [...pings, rebuild].map((job) => String(job.id));
    for (const point of points) {
      expect(Object.keys(point.attributes).sort()).toEqual([
        'prb.job.name',
        'prb.job.result',
        'prb.queue',
      ]);
      for (const value of Object.values(point.attributes)) expect(ids).not.toContain(value);
    }
  });
});
