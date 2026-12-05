import { Redis } from 'ioredis';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { startPostgres, startRedis } from './containers.js';

const saved = {
  TEST_POSTGRES_URL: process.env.TEST_POSTGRES_URL,
  TEST_REDIS_URL: process.env.TEST_REDIS_URL,
};

function restoreEnv() {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
}

afterEach(restoreEnv);

async function pgQuery(
  url: string,
  run: (c: pg.Client) => Promise<pg.QueryResult>,
): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function redisCommand(url: string, run: (r: Redis) => Promise<string>): Promise<string> {
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 3000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  try {
    await redis.connect();
    return await run(redis);
  } finally {
    redis.disconnect();
  }
}

describe('startPostgres', () => {
  it('TC-R1-01-11 starts PostgreSQL 16, answers select 1, and stops', async () => {
    Reflect.deleteProperty(process.env, 'TEST_POSTGRES_URL');
    const db = await startPostgres();
    const one = await pgQuery(db.url, (c) => c.query('select 1 as n'));
    expect(one.rows[0]).toEqual({ n: 1 });
    const version = await pgQuery(db.url, (c) => c.query('show server_version_num'));
    const num = Number((version.rows[0] as { server_version_num: string }).server_version_num);
    expect(num).toBeGreaterThanOrEqual(160000);
    expect(num).toBeLessThanOrEqual(169999);
    await db.stop();
    await expect(pgQuery(db.url, (c) => c.query('select 1'))).rejects.toThrow();
  });

  it('TC-R1-01-13 uses TEST_POSTGRES_URL and does not stop that server', async () => {
    Reflect.deleteProperty(process.env, 'TEST_POSTGRES_URL');
    const a = await startPostgres();
    try {
      process.env.TEST_POSTGRES_URL = a.url;
      const b = await startPostgres();
      expect(b.url).toBe(a.url);
      await b.stop();
      const one = await pgQuery(a.url, (c) => c.query('select 1 as n'));
      expect(one.rows[0]).toEqual({ n: 1 });
    } finally {
      await a.stop();
    }
  });
});

describe('startRedis', () => {
  it('TC-R1-01-12 starts Redis 7, answers PING, and stops', async () => {
    Reflect.deleteProperty(process.env, 'TEST_REDIS_URL');
    const redis = await startRedis();
    expect(await redisCommand(redis.url, (r) => r.ping())).toBe('PONG');
    expect(await redisCommand(redis.url, (r) => r.info('server'))).toContain('redis_version:7.');
    await redis.stop();
    await expect(redisCommand(redis.url, (r) => r.ping())).rejects.toThrow();
  });

  it('TC-R1-01-13 uses TEST_REDIS_URL and does not stop that server', async () => {
    Reflect.deleteProperty(process.env, 'TEST_REDIS_URL');
    const a = await startRedis();
    try {
      process.env.TEST_REDIS_URL = a.url;
      const b = await startRedis();
      expect(b.url).toBe(a.url);
      await b.stop();
      expect(await redisCommand(a.url, (r) => r.ping())).toBe('PONG');
    } finally {
      await a.stop();
    }
  });
});
