import { Redis } from 'ioredis';
import { afterEach, describe, expect, it } from 'vitest';
import { startOwnRedis, type OwnRedis } from './own-redis.js';
import { dumpRedis } from './redis-dump.js';
import { testPassword } from './secrets.js';

const savedRedisUrl = process.env.TEST_REDIS_URL;
const started: OwnRedis[] = [];

afterEach(async () => {
  if (savedRedisUrl === undefined) Reflect.deleteProperty(process.env, 'TEST_REDIS_URL');
  else process.env.TEST_REDIS_URL = savedRedisUrl;
  for (const redis of started.splice(0)) await redis.stop();
});

function client(url: string): Redis {
  return new Redis(url, {
    lazyConnect: true,
    connectTimeout: 1000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
}

async function withClient<T>(url: string, run: (r: Redis) => Promise<T>): Promise<T> {
  const redis = client(url);
  try {
    await redis.connect();
    return await run(redis);
  } finally {
    redis.disconnect();
  }
}

describe('startOwnRedis', () => {
  it('TC-R1-05-17 (support) startOwnRedis gives a Redis that stops and starts on the same URL', async () => {
    process.env.TEST_REDIS_URL = 'redis://127.0.0.1:1';
    const own = await startOwnRedis();
    started.push(own);
    expect(own.url).not.toBe('redis://127.0.0.1:1');
    expect(own.url.startsWith('redis://')).toBe(true);
    const url = own.url;
    expect(await withClient(url, (r) => r.ping())).toBe('PONG');
    await withClient(url, (r) => r.set('kept', 'no'));

    await own.stopServer();
    await expect(withClient(url, (r) => r.ping())).rejects.toThrow();

    await own.startServer();
    expect(own.url).toBe(url);
    expect(await withClient(url, (r) => r.ping())).toBe('PONG');
    // No persistence: the data of the stopped server is lost.
    expect(await withClient(url, (r) => r.get('kept'))).toBeNull();
  });
});

describe('startOwnRedis with a password', () => {
  it('TC-R1-39-90 a server with a password refuses a client without it', async () => {
    // Made at run time (no password text in the repository).
    const password = testPassword('queue-pw');
    const own = await startOwnRedis({ password });
    started.push(own);
    expect(own.url).not.toContain(password);
    const withPassword = new Redis(own.url, {
      lazyConnect: true,
      connectTimeout: 1000,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
      password,
    });
    try {
      await withPassword.connect();
      expect(await withPassword.ping()).toBe('PONG');
    } finally {
      withPassword.disconnect();
    }
    // ioredis 6 sends HELLO at the connect: the server answers NOAUTH (an 'error' event), and the
    // PING rejects.
    const errors: string[] = [];
    const withoutPassword = new Redis(own.url, {
      lazyConnect: true,
      connectTimeout: 1000,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    withoutPassword.on('error', (error: Error) => errors.push(error.message));
    try {
      await expect(withoutPassword.connect().then(() => withoutPassword.ping())).rejects.toThrow();
    } finally {
      withoutPassword.disconnect();
    }
    expect(errors.some((message) => message.includes('NOAUTH'))).toBe(true);
  });
});

describe('dumpRedis', () => {
  it('TC-R1-05-10 (support) dumpRedis reads each key type', async () => {
    const own = await startOwnRedis();
    started.push(own);
    const dump = await withClient(own.url, async (r) => {
      await r.set('k:string', 'v-string');
      await r.hset('k:hash', 'h-field', 'h-value');
      await r.rpush('k:list', 'l-one', 'l-two');
      await r.sadd('k:set', 's-member');
      await r.zadd('k:zset', 42, 'z-member');
      await r.xadd('k:stream', '*', 'x-field', 'x-value');
      return dumpRedis(r);
    });
    for (const text of [
      'k:string',
      'v-string',
      'k:hash',
      'h-field',
      'h-value',
      'k:list',
      'l-one',
      'l-two',
      'k:set',
      's-member',
      'k:zset',
      'z-member',
      '42',
      'k:stream',
      'x-field',
      'x-value',
    ]) {
      expect(dump).toContain(text);
    }
  });
});
