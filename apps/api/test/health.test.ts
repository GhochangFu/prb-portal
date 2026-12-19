import { createServer, type Server, type Socket } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { removeContainer, testPassword } from '@prb/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import request from 'supertest';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';

// Made at run time (no password text in the repository).
const DB_PASSWORD = testPassword('pg');
const shared = { postgresUrl: inject('postgresUrl'), redisUrl: inject('redisUrl') };
const open: INestApplication[] = [];

async function healthOf(urls: { postgresUrl: string; redisUrl: string }) {
  const app = await createApp(testConfig('candidate', urls), { logStream: new LogCapture() });
  await app.init();
  open.push(app);
  return app.getHttpServer() as Parameters<typeof request>[0];
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((a) => a.close()));
});

function expectNoDetail(text: string) {
  expect(text).not.toContain('ECONNREFUSED');
  expect(text).not.toContain('localhost');
  expect(text).not.toContain('127.0.0.1');
  expect(text).not.toMatch(/\bat \S+/);
}

describe('health when a dependency is down', () => {
  it('TC-R1-01-15 reports redis down with 503 and no technical detail', async () => {
    const redis = await new RedisContainer('redis:7-alpine').start();
    const server = await healthOf({ ...shared, redisUrl: redis.getConnectionUrl() });
    expect((await request(server).get('/health')).status).toBe(200);
    await removeContainer(redis);
    const res = await request(server).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      group: 'candidate',
      checks: { postgres: 'up', redis: 'down', queueRedis: 'down' },
    });
    expectNoDetail(res.text);
    expect(res.text).not.toContain(String(redis.getPort()));
  });

  it('TC-R1-01-16 reports postgres down with 503 and does not show the password', async () => {
    const pg = await new PostgreSqlContainer('postgres:16-alpine')
      .withPassword(DB_PASSWORD)
      .start();
    const server = await healthOf({ ...shared, postgresUrl: pg.getConnectionUri() });
    expect((await request(server).get('/health')).status).toBe(200);
    await removeContainer(pg);
    const res = await request(server).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'error',
      group: 'candidate',
      checks: { postgres: 'down', redis: 'up', queueRedis: 'up' },
    });
    expect(res.text).not.toContain(DB_PASSWORD);
    expectNoDetail(res.text);
  });
});

describe('health with a dependency that does not answer', () => {
  let silent: Server | undefined;
  const sockets: Socket[] = [];

  afterEach(async () => {
    sockets.splice(0).forEach((s) => s.destroy());
    await new Promise<void>((resolve) => {
      if (silent)
        silent.close(() => {
          resolve();
        });
      else resolve();
    });
    silent = undefined;
  });

  // A TCP server that accepts each connection and never sends a byte.
  async function silentServer(): Promise<number> {
    silent = createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => silent?.listen(0, '127.0.0.1', resolve));
    const address = silent.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    return address.port;
  }

  it.each(['postgres', 'redis'] as const)(
    'TC-R1-01-17 reports %s down in less than 3 seconds when it does not answer',
    async (dependency) => {
      const port = await silentServer();
      const urls =
        dependency === 'postgres'
          ? { ...shared, postgresUrl: `postgres://u:p@127.0.0.1:${port}/db` }
          : { ...shared, redisUrl: `redis://127.0.0.1:${port}` };
      const server = await healthOf(urls);
      const started = Date.now();
      const res = await request(server).get('/health');
      const elapsed = Date.now() - started;
      expect(res.status).toBe(503);
      expect((res.body as { checks: Record<string, string> }).checks[dependency]).toBe('down');
      expect(elapsed).toBeLessThan(3000);
    },
  );
});
