// R1-39: the OTP service adds its jobs on the Redis of REDIS_QUEUE_URL (design §15). The OTP
// state, the limits and the bot check stay on the Redis of REDIS_URL. The health check reports
// the 2 Redis servers. RA is the Redis of REDIS_URL, RQ the Redis of REDIS_QUEUE_URL and RQP a
// Redis with a password. Each test has a new BullMQ prefix P and starts with FLUSHALL on RA and
// RQ. The apps use the real clock.
import { randomBytes } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import {
  normalizeRecipient,
  otpCooldownKey,
  otpStateKey,
  recipientHash,
  openNotificationQueue,
} from '@prb/notify';
import type { RecipientDirectory } from '@prb/notify';
import { startOwnRedis, testPassword, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.factory.js';
import type { OtpAppConfig } from '../src/config.js';
import { LogCapture, ORIGIN, testConfig } from './helpers.js';

const REQUEST = '/candidate/v1/otp/request';
const MOB = '9876543210';
const BODY = { purpose: 'registration', channel: 'sms', recipient: MOB };
const ACC = '{"status":"accepted","expiresInSeconds":600,"resendAfterSeconds":60}';
const IPA = '203.0.113.7';

type Server = Parameters<typeof request>[0];

// The directory D of R1-05: MOB has no account.
const directory: RecipientDirectory = {
  hasAccount: (input) =>
    Promise.resolve(input.channel === 'sms' && input.recipient === '9876500001'),
};

function ignore(): void {
  // The errors of a stopped Redis server. The client connects again.
}

// HP(R): the text <host>:<port> of the server.
function hp(own: OwnRedis): string {
  const url = new URL(own.url);
  return `${url.hostname}:${url.port}`;
}

let ra: OwnRedis;
let rq: OwnRedis;
let rqp: OwnRedis;
// The password of RQP. Made at run time (no password text in the repository).
const rqpPassword = testPassword('queue-pw');
const admins = new Map<OwnRedis, Redis>();
const closers: (() => Promise<unknown>)[] = [];
let prefix: string;

beforeAll(async () => {
  [ra, rq, rqp] = await Promise.all([
    startOwnRedis(),
    startOwnRedis(),
    startOwnRedis({ password: rqpPassword }),
  ]);
  for (const own of [ra, rq]) {
    const client = new Redis(own.url);
    client.on('error', ignore);
    admins.set(own, client);
  }
});

afterAll(async () => {
  for (const client of admins.values()) client.disconnect();
  await Promise.all([ra.stop(), rq.stop(), rqp.stop()]);
});

beforeEach(async () => {
  prefix = `t39-${randomBytes(4).toString('hex')}`;
  await Promise.all([...admins.values()].map((client) => client.flushall()));
});

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  // A test can stop a server: the next test needs it (docker start of a running container does
  // nothing).
  await Promise.all([ra.startServer(), rq.startServer()]);
});

function admin(own: OwnRedis): Redis {
  const client = admins.get(own);
  if (client === undefined) throw new Error('no admin client');
  return client;
}

interface OtpApp {
  app: INestApplication;
  server: Server;
  logs: LogCapture;
  config: OtpAppConfig;
  post(): Promise<request.Response>;
  health(): Promise<request.Response>;
}

async function otpApp(redisQueueUrl: string, init = true): Promise<OtpApp> {
  const logs = new LogCapture();
  const config: OtpAppConfig = { ...testConfig(ra.url), redisQueueUrl, trustProxyHops: 1 };
  const app = await createApp(config, {
    logStream: logs,
    otp: { queuePrefix: prefix, directory },
  });
  closers.unshift(() => app.close());
  if (init) await app.init();
  const server = app.getHttpServer() as Server;
  return {
    app,
    server,
    logs,
    config,
    post: () =>
      request(server).post(REQUEST).set('X-Forwarded-For', IPA).set('Origin', ORIGIN).send(BODY),
    health: () => request(server).get('/health'),
  };
}

// The notification queue of the test on a Redis, with the prefix P.
function queueOn(own: OwnRedis) {
  const connection = new Redis(own.url, { maxRetriesPerRequest: null });
  connection.on('error', ignore);
  const queue = openNotificationQueue({ connection, prefix });
  queue.on('error', ignore);
  closers.push(
    () => queue.close(),
    () => connection.quit(),
  );
  return queue;
}

async function jobTotal(own: OwnRedis): Promise<number> {
  const counts = await queueOn(own).getJobCounts();
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

// The hash h of MOB with the key of the settings of the app.
function hashOfMob(o: OtpApp): string {
  return recipientHash(o.config.otp.otpHmacKey, 'sms', normalizeRecipient('sms', MOB));
}

// Waits until the check is true (each 100 ms, at most ms).
async function until(check: () => Promise<boolean>, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`${what}: not true after ${String(ms)} ms`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// The queue of the app writes its meta hash on RQ after its start.
async function queueReady(own: OwnRedis): Promise<void> {
  await until(
    async () => (await admin(own).exists(`${prefix}:notification:meta`)) === 1,
    10_000,
    'the queue meta',
  );
}

function expectInternalError(res: request.Response): void {
  expect(res.status).toBe(500);
  expect(res.body).toStrictEqual({
    error: 'internal_error',
    requestId: res.headers['x-request-id'],
  });
}

describe('the OTP service and the queue Redis (R1-39)', () => {
  it('TC-R1-39-33 the health check reports the 2 Redis servers', async () => {
    const o = await otpApp(rq.url);

    const up = await o.health();
    expect(up.status).toBe(200);
    expect(up.body).toStrictEqual({
      status: 'ok',
      service: 'otp',
      checks: { redis: 'up', queueRedis: 'up' },
    });

    await rq.stopServer();
    const down = await o.health();
    expect(down.status).toBe(503);
    expect(down.body).toStrictEqual({
      status: 'error',
      service: 'otp',
      checks: { redis: 'up', queueRedis: 'down' },
    });
  });

  it('TC-R1-39-25 a stopped queue Redis gives a safe 500 and keeps the OTP state', async () => {
    const o = await otpApp(rq.url);
    await queueReady(rq);
    await rq.stopServer();

    const started = Date.now();
    const first = await o.post();
    expect(Date.now() - started).toBeLessThanOrEqual(5000);
    expectInternalError(first);
    const requestId = first.headers['x-request-id'];
    const failed = o.logs.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === 'otp_request_failed');
    expect(failed.map((line) => line.requestId)).toEqual([requestId]);
    expect(o.logs.text).not.toContain(hp(rq));
    expect(first.text).not.toContain(hp(rq));
    const h = hashOfMob(o);
    expect(await admin(ra).exists(otpStateKey('registration', h))).toBe(1);
    expect(await admin(ra).exists(otpCooldownKey('registration', h))).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 10_000));
    const second = await o.post();
    expect(second.status).toBe(429);
    const retryAfter = Number(second.headers['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(50);
    expect(second.text).not.toContain(hp(rq));
  }, 60_000);

  it('TC-R1-39-26 a stopped REDIS_URL Redis adds no job', async () => {
    const o = await otpApp(rq.url);
    await queueReady(rq);
    await ra.stopServer();

    const started = Date.now();
    const res = await o.post();
    expect(Date.now() - started).toBeLessThanOrEqual(5000);
    expectInternalError(res);

    expect(await queueOn(rq).getJobCounts()).toSatisfy((counts: Record<string, number>) =>
      Object.values(counts).every((n) => n === 0),
    );
  });

  it('TC-R1-39-28 a wrong queue password is in no output', async () => {
    const wrong = testPassword('wrong-pw');
    const writes: string[] = [];
    const keep = (chunk: unknown): void => {
      writes.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
    };
    const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      keep(chunk);
      return true;
    });
    const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      keep(chunk);
      return true;
    });
    try {
      const o = await otpApp(`redis://:${wrong}@${hp(rqp)}`);

      const health = await o.health();
      expect(health.status).toBe(503);
      expect(health.body).toStrictEqual({
        status: 'error',
        service: 'otp',
        checks: { redis: 'up', queueRedis: 'down' },
      });
      const res = await o.post();
      expectInternalError(res);
      await new Promise((resolve) => setTimeout(resolve, 3000));

      for (const text of [o.logs.text, health.text, res.text, writes.join('')]) {
        for (const secret of [wrong, rqpPassword, hp(rqp)]) {
          expect(text).not.toContain(secret);
        }
      }
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
  });

  it('TC-R1-39-35 the start does not wait for the queue Redis, and the service recovers', async () => {
    await rq.stopServer();
    const started = Date.now();
    const o = await otpApp(rq.url, false);
    await o.app.listen(0, '127.0.0.1');
    expect(Date.now() - started).toBeLessThanOrEqual(5000);
    const { port } = (o.app.getHttpServer() as HttpServer).address() as AddressInfo;
    const base = `http://127.0.0.1:${String(port)}`;

    const down = await request(base).get('/health');
    expect(down.status).toBe(503);
    expect((down.body as { checks: { queueRedis: string } }).checks.queueRedis).toBe('down');

    await rq.startServer();
    const end = Date.now() + 10_000;
    let health = await request(base).get('/health');
    while (health.status !== 200 && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      health = await request(base).get('/health');
    }
    expect(health.status).toBe(200);
    expect((health.body as { checks: { queueRedis: string } }).checks.queueRedis).toBe('up');

    const res = await request(base)
      .post(REQUEST)
      .set('X-Forwarded-For', IPA)
      .set('Origin', ORIGIN)
      .send(BODY);
    expect(res.status).toBe(202);
    const jobs = await queueOn(rq).getJobs();
    expect(jobs).toHaveLength(1);
    const keys = await admin(rq).keys(`${prefix}:notification:*`);
    expect(keys.filter((key) => key === `${prefix}:notification:${String(jobs[0]?.id)}`)).toEqual([
      `${prefix}:notification:${String(jobs[0]?.id)}`,
    ]);
  }, 60_000);

  it('TC-R1-39-36 2 requests at the same time give 1 job and 1 state', async () => {
    const o = await otpApp(rq.url);
    await queueReady(rq);

    const answers = await Promise.all([o.post(), o.post()]);

    expect(answers.map((res) => res.status).sort()).toEqual([202, 429]);
    const accepted = answers.find((res) => res.status === 202);
    const limited = answers.find((res) => res.status === 429);
    expect(accepted?.text).toBe(ACC);
    expect(limited?.headers['retry-after']).toMatch(/^[0-9]+$/);
    expect(await jobTotal(rq)).toBe(1);
    expect(await admin(ra).keys('otp:state:registration:*')).toHaveLength(1);
  });
});
