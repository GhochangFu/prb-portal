// R1-39: the health check of the candidate group reports the Redis of the queues (queueRedis). The
// admin group adds no job, so its body does not change (open point O2). RA is the Redis of
// REDIS_URL and RQ the Redis of REDIS_QUEUE_URL; PostgreSQL is the server of the API tests.
import type { INestApplication } from '@nestjs/common';
import type { ApiGroup } from '@prb/config';
import { startOwnRedis, type OwnRedis } from '@prb/testing';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';

type Server = Parameters<typeof request>[0];

const postgresUrl = inject('postgresUrl');
let ra: OwnRedis;
let rq: OwnRedis;
const open: INestApplication[] = [];

beforeAll(async () => {
  [ra, rq] = await Promise.all([startOwnRedis(), startOwnRedis()]);
});

afterAll(async () => {
  await Promise.all([ra.stop(), rq.stop()]);
});

afterEach(async () => {
  await Promise.all(open.splice(0).map((a) => a.close()));
  // A test can stop a server: the next test needs it (docker start of a running container does
  // nothing).
  await Promise.all([ra.startServer(), rq.startServer()]);
});

// An app of the group with REDIS_URL = RA and REDIS_QUEUE_URL = the given URL.
async function healthOf(group: ApiGroup, redisQueueUrl: string): Promise<Server> {
  const config = { ...testConfig(group, { postgresUrl, redisUrl: ra.url }), redisQueueUrl };
  const app = await createApp(config, { logStream: new LogCapture() });
  await app.init();
  open.push(app);
  const server: Server = app.getHttpServer();
  return server;
}

describe('the health check and the queue Redis (R1-39)', () => {
  it('TC-R1-39-29 the candidate group reports the queue Redis', async () => {
    const server = await healthOf('candidate', rq.url);
    const res = await request(server).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      status: 'ok',
      group: 'candidate',
      checks: { postgres: 'up', redis: 'up', queueRedis: 'up' },
    });
    expect(res.text).not.toContain('redis://');
    for (const own of [ra, rq]) {
      const url = new URL(own.url);
      expect(res.text).not.toContain(url.hostname);
      expect(res.text).not.toContain(url.port);
    }
  });

  it('TC-R1-39-30 a stopped queue Redis gives 503 in 5 s or less', async () => {
    const server = await healthOf('candidate', rq.url);
    await rq.stopServer();
    const started = Date.now();
    const res = await request(server).get('/health');
    expect(Date.now() - started).toBeLessThanOrEqual(5000);
    expect(res.status).toBe(503);
    expect(res.body).toStrictEqual({
      status: 'error',
      group: 'candidate',
      checks: { postgres: 'up', redis: 'up', queueRedis: 'down' },
    });
  });

  it('TC-R1-39-31 a stopped REDIS_URL Redis gives 503 and queueRedis up', async () => {
    const server = await healthOf('candidate', rq.url);
    await ra.stopServer();
    const res = await request(server).get('/health');
    expect(res.status).toBe(503);
    expect((res.body as { checks: unknown }).checks).toStrictEqual({
      postgres: 'up',
      redis: 'down',
      queueRedis: 'up',
    });
  });

  it('TC-R1-39-32 1 Redis for both gives the same state for both', async () => {
    // No REDIS_QUEUE_URL: the value of REDIS_URL.
    const server = await healthOf('candidate', ra.url);
    const up = await request(server).get('/health');
    expect(up.status).toBe(200);
    expect((up.body as { checks: unknown }).checks).toStrictEqual({
      postgres: 'up',
      redis: 'up',
      queueRedis: 'up',
    });

    await ra.stopServer();
    const down = await request(server).get('/health');
    expect(down.status).toBe(503);
    expect((down.body as { checks: unknown }).checks).toStrictEqual({
      postgres: 'up',
      redis: 'down',
      queueRedis: 'down',
    });
  });

  it('TC-R1-39-34 the admin group does not report the queue Redis', async () => {
    const server = await healthOf('admin', rq.url);
    await rq.stopServer();
    const res = await request(server).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      status: 'ok',
      group: 'admin',
      checks: { postgres: 'up', redis: 'up' },
    });
  });
});
