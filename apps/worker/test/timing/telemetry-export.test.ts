// The telemetry of the built worker entry (dist/main.js) as a child process (R1-40): OTLP over
// HTTP to a fake receiver. It runs in the timing run, with the other tests of the entry file.
import { fileURLToPath } from 'node:url';
import {
  notifyTestEnv,
  otlpPoints,
  otlpSpans,
  startEntry,
  startOtlpReceiver,
  startOwnRedis,
} from '@prb/testing';
import { Queue, QueueEvents } from 'bullmq';
import { describe, expect, it } from 'vitest';
import { QUEUES } from '../../src/queues.js';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

async function until(check: () => boolean, limitMs: number): Promise<void> {
  const end = Date.now() + limitMs;
  while (!check()) {
    if (Date.now() > end) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('telemetry of the worker entry', () => {
  it('TC-R1-40-15 the worker sends traces and metrics over OTLP HTTP', async () => {
    const [redis, receiver] = await Promise.all([startOwnRedis(), startOtlpReceiver()]);
    const p = startEntry(mainJs, {
      PATH: process.env.PATH,
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: 'postgres://prb_app@127.0.0.1:1/prb_central',
      REDIS_URL: redis.url,
      LOG_LEVEL: 'info',
      AUDIT_S3_BUCKET: 'prb-audit-test',
      AUDIT_S3_ENDPOINT: 'http://127.0.0.1:9',
      AUDIT_RETENTION_DAYS: '3650',
      ...notifyTestEnv(),
      OTEL_EXPORTER_OTLP_ENDPOINT: receiver.url,
      OTEL_METRIC_EXPORT_INTERVAL: '1000',
    });
    const queue = new Queue(QUEUES.system, { connection: { url: redis.url } });
    const events = new QueueEvents(QUEUES.system, { connection: { url: redis.url } });
    try {
      await events.waitUntilReady();
      const job = await queue.add('system.ping', {});
      expect(await job.waitUntilFinished(events, 30_000)).toEqual({ pong: true });
      const consumer = () =>
        otlpSpans(receiver.requests).find(
          (s) => s.kind === 5 && s.attributes['messaging.destination.name'] === 'system',
        );
      const metric = () =>
        otlpPoints(receiver.requests).some(
          (point) =>
            point.metric === 'prb.worker.job.duration' &&
            point.attributes['prb.queue'] === 'system' &&
            point.attributes['prb.job.result'] === 'completed',
        );
      await until(() => consumer() !== undefined && metric(), 15_000);
      expect(consumer()?.service).toBe('prb-worker');
      expect(metric()).toBe(true);
      expect(otlpPoints(receiver.requests).every((point) => point.service === 'prb-worker')).toBe(
        true,
      );
    } finally {
      await events.close();
      await queue.close();
      await p.kill();
      await receiver.stop();
      await redis.stop();
    }
  });
});
