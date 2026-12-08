// The world of the bot-check tests: an own Redis for each test file (FLUSHALL before each test), a
// fake clock at T0 and a new HMAC key for each test.
import { createHash } from 'node:crypto';
import { startOwnRedis, testPassword } from '@prb/testing';
import type { OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import {
  createBotCheckGate,
  createFakeAdapter,
  createPowAdapter,
  loadBotCheckConfig,
} from '../../src/index.js';
import type { BotCheckAdapter, BotCheckGate } from '../../src/index.js';

export const T0 = Date.parse('2026-12-08T10:00:00.000Z');
export const IPA = '203.0.113.7';
// The difficulty of the tests: a solution needs about 256 tries.
export const BITS = 8;

// The parts of a challenge.
export function parts(challenge: string): { payload: string; signature: string } {
  const [payload = '', signature = ''] = challenge.split('.');
  return { payload, signature };
}

// The JSON object of the payload of a challenge.
export function payloadOf(challenge: string): Record<string, unknown> {
  const text = Buffer.from(parts(challenge).payload, 'base64url').toString('utf8');
  return JSON.parse(text) as Record<string, unknown>;
}

// The payload of an object as base64url (the keys in the order of the object).
export function encodePayload(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

// The number of leading zero bits of SHA-256 of `<challenge>:<nonce>`, at most 32. The test has
// its own check: it does not use the code under test.
export function zeroBits(challenge: string, nonce: string): number {
  const hash = createHash('sha256').update(`${challenge}:${nonce}`).digest();
  let count = 0;
  for (const byte of hash.subarray(0, 4)) {
    if (byte === 0) {
      count += 8;
      continue;
    }
    return count + Math.clz32(byte) - 24;
  }
  return count;
}

// The first nonces of the form t<n> that solve the challenge.
export function rightNonces(challenge: string, count: number): string[] {
  const bits = Number(payloadOf(challenge).bits);
  const found: string[] = [];
  for (let n = 0; found.length < count; n += 1) {
    if (zeroBits(challenge, `t${String(n)}`) >= bits) found.push(`t${String(n)}`);
  }
  return found;
}

// The first nonce of the form w<n> that does not solve the challenge.
export function wrongNonce(challenge: string): string {
  const bits = Number(payloadOf(challenge).bits);
  for (let n = 0; ; n += 1) {
    if (zeroBits(challenge, `w${String(n)}`) < bits) return `w${String(n)}`;
  }
}

export interface BotWorld {
  redis: Redis; // the client of the code under test
  hmacKey: string; // testPassword('bot-hmac')
  now: () => Date;
  // Sets the clock to T0 + seconds.
  at(seconds: number): void;
  // The pow adapter with BITS and a challenge life of 300 s, on the clock of the world.
  pow(hmacKey?: string): BotCheckAdapter;
  // The fake adapter with BITS and a challenge life of 300 s, on the clock of the world.
  fake(): BotCheckAdapter;
  // A gate with the settings of the environment (adapter pow, the key of the world, BITS) and
  // the changes.
  gate(changes?: Record<string, string>): BotCheckGate;
  // All keys of Redis that match the pattern.
  keys(pattern: string): Promise<string[]>;
}

// Registers the hooks of the test file. The returned function gives the world of the running test.
export function useBotWorld(): () => BotWorld {
  let own: OwnRedis | undefined;
  let admin: Redis | undefined;
  let world: BotWorld | undefined;
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    own = await startOwnRedis();
    admin = new Redis(own.url);
  });

  afterAll(async () => {
    admin?.disconnect();
    await own?.stop();
  });

  beforeEach(async () => {
    if (own === undefined || admin === undefined) throw new Error('no Redis');
    await admin.flushall();
    const redis = new Redis(own.url);
    closers.push(() => redis.quit());
    const hmacKey = testPassword('bot-hmac');
    let current = T0;
    const now = () => new Date(current);
    const client = admin;
    world = {
      redis,
      hmacKey,
      now,
      at(seconds) {
        current = T0 + seconds * 1000;
      },
      pow(key = hmacKey) {
        return createPowAdapter({
          redis,
          hmacKey: key,
          difficultyBits: BITS,
          challengeTtlSeconds: 300,
          now,
        });
      },
      fake() {
        return createFakeAdapter({ redis, difficultyBits: BITS, challengeTtlSeconds: 300, now });
      },
      gate(changes = {}) {
        const config = loadBotCheckConfig({
          NODE_ENV: 'test',
          BOT_CHECK_ADAPTER: 'pow',
          BOT_CHECK_HMAC_KEY: hmacKey,
          BOT_CHECK_DIFFICULTY_BITS: String(BITS),
          ...changes,
        });
        return createBotCheckGate({ redis, config, now });
      },
      async keys(pattern) {
        return (await client.keys(pattern)).sort();
      },
    };
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
    world = undefined;
  });

  return () => {
    if (world === undefined) throw new Error('the bot-check world runs only in a test');
    return world;
  };
}
