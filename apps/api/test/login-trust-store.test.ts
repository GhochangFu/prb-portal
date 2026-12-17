// The Redis store of the trusted devices (R1-70, planner decisions P3 to P7). Redis holds only
// keyed hashes (HMAC-SHA256) of a token and of an account, each key with a TTL. The clock is the
// clock of the test. The store has its own Redis client; the test reads Redis with another client.
import { loginTrustIndexKey } from '@prb/accounts';
import { dumpRedis, startOwnRedis, testPassword, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLoginTrust,
  type LoginTrust,
  type LoginTrustDeps,
  type TrustAccount,
} from '../src/common/login-trust/login-trust.store.js';
import { makeTrustValue } from '../src/common/login-trust/trust-cookie.js';

const T0 = Date.parse('2026-12-08T10:00:00.000Z');
const LIFE = 2592000;
const PREFIX = 'login:trust:';
const KEY_NAME = /^login:trust:(a:|g:)?[0-9a-f]{64}$/;
const RECORD_KEY = /^login:trust:[0-9a-f]{64}$/;
const U1: TrustAccount = { id: 'u1', passwordHash: 'hash-1' };
const U2: TrustAccount = { id: 'u2', passwordHash: 'hash-2' };

let own: OwnRedis;
let redis: Redis; // the reader of the test
let storeRedis: Redis; // the client of the stores
let KH1: string;
let KH2: string;
let nowMs = T0;
const now = (): Date => new Date(nowMs);
// The clock of the test: T0 + seconds. The seconds can have a fraction.
function at(seconds: number): void {
  nowMs = T0 + Math.round(seconds * 1000);
}

function deps(changes: Partial<LoginTrustDeps> = {}): LoginTrustDeps {
  return {
    redis: storeRedis,
    hmacKey: KH1,
    prefix: PREFIX,
    lifeSeconds: LIFE,
    maxDevices: 5,
    maxFailures: 5,
    windowSeconds: 900,
    now,
    ...changes,
  };
}

function store(changes: Partial<LoginTrustDeps> = {}): LoginTrust {
  return createLoginTrust(deps(changes));
}

// A new trust of the account, from a read of the generation now.
async function make(
  s: LoginTrust,
  account: TrustAccount,
  replaces?: string,
): Promise<{ token: string; value: string }> {
  const made = await s.create({
    account,
    generation: await s.generation(account.id),
    ...(replaces === undefined ? {} : { replaces }),
  });
  expect(made).toBeDefined();
  return made as { token: string; value: string };
}

async function recordKeys(): Promise<string[]> {
  return (await redis.keys(`${PREFIX}*`)).filter((key) => RECORD_KEY.test(key));
}

async function expectTtls(): Promise<void> {
  for (const key of await redis.keys('*')) {
    const ttl = await redis.ttl(key);
    expect(ttl, key).toBeGreaterThan(0);
    expect(ttl, key).toBeLessThanOrEqual(LIFE + 60);
  }
}

beforeAll(async () => {
  own = await startOwnRedis();
  redis = new Redis(own.url, { maxRetriesPerRequest: 1 });
  storeRedis = new Redis(own.url, { maxRetriesPerRequest: 1 });
  KH1 = testPassword('trust-kh1');
  KH2 = testPassword('trust-kh2');
});

afterAll(async () => {
  redis.disconnect();
  storeRedis.disconnect();
  await own.stop();
});

beforeEach(async () => {
  await redis.flushall();
  at(0);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('login trust store', () => {
  it('TC-R1-70-02 Redis holds only keyed hashes of a trust, with an end time', async () => {
    const s = store();
    const t1 = await make(s, U1);
    at(LIFE - 0.001);
    expect(await s.check(t1.token, U1)).toBe(true);
    at(LIFE);
    expect(await s.check(t1.token, U1)).toBe(false);
    at(1);
    expect(await s.check(t1.token, U2)).toBe(false);
    expect(await s.check(makeTrustValue(KH1).token, U1)).toBe(false);

    const keys = await redis.keys('*');
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(key).toMatch(KEY_NAME);
    const dump = await dumpRedis(redis);
    const sig = t1.value.slice(44);
    for (const text of [
      'u1',
      '9876500001',
      '203.0.113',
      'hash-1',
      t1.token,
      t1.value,
      sig,
      Buffer.from(t1.token, 'base64url').toString('hex'),
    ]) {
      expect(dump).not.toContain(text);
    }
    await expectTtls();

    const other = store({ hmacKey: KH2 });
    await make(other, U1);
    const after = await redis.keys('*');
    const added = after.filter((key) => !keys.includes(key));
    expect(added.length).toBeGreaterThan(0);
    for (const key of added) expect(keys).not.toContain(key);
    expect(after.filter((key) => keys.includes(key))).toHaveLength(keys.length);
  });

  it('TC-R1-70-02 [binding and tries] a trust is bound to the password hash and ends at the 5th wrong try', async () => {
    const s = store();
    const t1 = await make(s, U1);
    expect(await s.check(t1.token, { id: 'u1', passwordHash: 'hash-9' })).toBe(false);
    expect(await s.check(t1.token, U1)).toBe(true);

    const t = await make(s, U1);
    for (let i = 0; i < 4; i += 1) {
      expect(await s.fail(t.token, 'u1')).toBe(false);
      expect(await s.check(t.token, U1)).toBe(true);
    }
    expect(await s.fail(t.token, 'u1')).toBe(true);
    expect(await s.check(t.token, U1)).toBe(false);
    const index = loginTrustIndexKey({ hmacKey: KH1, prefix: PREFIX }, 'u1');
    expect(await redis.zcard(index)).toBe(1);
    expect(await s.check(t1.token, U1)).toBe(true);

    // A new window after 900 s from the last wrong try.
    const t2 = await make(s, U1);
    for (let i = 0; i < 4; i += 1) expect(await s.fail(t2.token, 'u1')).toBe(false);
    at(900);
    expect(await s.fail(t2.token, 'u1')).toBe(false);
    expect(await s.check(t2.token, U1)).toBe(true);

    // An unknown token: no key.
    const before = (await redis.keys('*')).sort();
    expect(await s.fail(makeTrustValue(KH1).token, 'u1')).toBe(false);
    expect((await redis.keys('*')).sort()).toEqual(before);
  });

  it('TC-R1-70-03 an account has at most LOGIN_TRUST_MAX_DEVICES trusts, and the oldest is dropped', async () => {
    const s = store();
    const s1 = await make(s, U2);
    const tokens: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      at(i);
      tokens.push((await make(s, U1)).token);
    }
    expect(await s.check(tokens[0] ?? '', U1)).toBe(false);
    for (const token of tokens.slice(1)) expect(await s.check(token, U1)).toBe(true);
    const keyDeps = { hmacKey: KH1, prefix: PREFIX };
    expect(await redis.zcard(loginTrustIndexKey(keyDeps, 'u1'))).toBe(5);
    expect(await recordKeys()).toHaveLength(6);
    expect(await s.check(s1.token, U2)).toBe(true);

    // The cap 1.
    await redis.flushall();
    const one = store({ maxDevices: 1 });
    at(0);
    const first = await make(one, U1);
    at(1);
    const second = await make(one, U1);
    expect(await one.check(first.token, U1)).toBe(false);
    expect(await one.check(second.token, U1)).toBe(true);

    // The cap 20.
    await redis.flushall();
    const twenty = store({ maxDevices: 20 });
    const many: string[] = [];
    for (let i = 0; i < 21; i += 1) {
      at(i);
      many.push((await make(twenty, U1)).token);
    }
    expect(await twenty.check(many[0] ?? '', U1)).toBe(false);
    for (const token of many.slice(1)) expect(await twenty.check(token, U1)).toBe(true);
    const ttl = await redis.ttl(loginTrustIndexKey(keyDeps, 'u1'));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(LIFE + 60);
  });

  it('TC-R1-70-04 revokeAll ends all trusts of 1 account in 1 script, with no key scan', async () => {
    const spy = vi.spyOn(storeRedis, 'sendCommand');
    const s = store();
    const t1 = await make(s, U1);
    const t2 = await make(s, U1);
    const t3 = await make(s, U1);
    const s1 = await make(s, U2);

    spy.mockClear();
    await s.revokeAll('u1');
    expect(spy).toHaveBeenCalledTimes(1);
    for (const t of [t1, t2, t3]) expect(await s.check(t.token, U1)).toBe(false);
    expect(await s.check(s1.token, U2)).toBe(true);
    await expect(s.revokeAll('u1')).resolves.toBeUndefined();
    const t4 = await make(s, U1);
    expect(await s.check(t4.token, U1)).toBe(true);

    const names = spy.mock.calls.map(([command]) => command.name.toLowerCase());
    expect(names).not.toContain('scan');
    expect(names).not.toContain('keys');
    const generation = (await redis.keys(`${PREFIX}g:*`))[0] ?? '';
    const ttl = await redis.ttl(generation);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(LIFE + 60);
  });

  it('TC-R1-70-05 a trust made from a read before a revocation is not valid', async () => {
    const s = store();
    // (a)
    const g = await s.generation('u1');
    await s.revokeAll('u1');
    expect(await s.create({ account: U1, generation: g })).toBeUndefined();
    expect(await recordKeys()).toEqual([]);

    // (b)
    for (let run = 0; run < 20; run += 1) {
      const read = await s.generation('u1');
      const [made] = await Promise.all([
        s.create({ account: U1, generation: read }),
        s.revokeAll('u1'),
      ]);
      if (made !== undefined) expect(await s.check(made.token, U1)).toBe(false);
      expect(await recordKeys()).toEqual([]);
      const next = await make(s, U1);
      expect(await s.check(next.token, U1)).toBe(true);
    }
  });

  it('TC-R1-70-06 2 rotations of 1 trust at the same time give 2 new trusts and end the old one', async () => {
    const s = store();
    for (let run = 0; run < 10; run += 1) {
      at(run * 10);
      const t1 = await make(s, U1);
      at(run * 10 + 1);
      const g = await s.generation('u1');
      const [a, b] = await Promise.all([
        s.create({ account: U1, generation: g, replaces: t1.token }),
        s.create({ account: U1, generation: g, replaces: t1.token }),
      ]);
      expect(a).toBeDefined();
      expect(b).toBeDefined();
      expect(a?.token).not.toBe(b?.token);
      expect(await s.check(a?.token ?? '', U1)).toBe(true);
      expect(await s.check(b?.token ?? '', U1)).toBe(true);
      expect(await s.check(t1.token, U1)).toBe(false);
    }
    const keyDeps = { hmacKey: KH1, prefix: PREFIX };
    expect(await redis.zcard(loginTrustIndexKey(keyDeps, 'u1'))).toBeLessThanOrEqual(5);

    // A record of another account is not deleted (reading 5).
    const t1 = await make(s, U1);
    await make(s, U2, t1.token);
    expect(await s.check(t1.token, U1)).toBe(true);
  });

  it('TC-R1-70-08 revoke ends the trust of 1 device of the account in 1 script, and nothing else', async () => {
    const spy = vi.spyOn(storeRedis, 'sendCommand');
    const s = store();
    const keyDeps = { hmacKey: KH1, prefix: PREFIX };
    const index = loginTrustIndexKey(keyDeps, 'u1');
    const t1 = await make(s, U1);
    const t2 = await make(s, U1);
    const s1 = await make(s, U2);
    expect(await redis.zcard(index)).toBe(2);

    // (a) The own trust: its record and its index entry go, in 1 script; the other trusts stay.
    spy.mockClear();
    expect(await s.revoke(t1.token, 'u1')).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await s.check(t1.token, U1)).toBe(false);
    expect(await recordKeys()).toHaveLength(2);
    expect(await redis.zcard(index)).toBe(1);
    expect(await s.check(t2.token, U1)).toBe(true);
    expect(await s.check(s1.token, U2)).toBe(true);
    // No revocation of all: the generation of the account does not change.
    expect(await s.generation('u1')).toBe('0');

    // (b) A trust of another account, (c) a token with no record and (d) the same token again:
    // false, and Redis does not change.
    const before = await dumpRedis(redis);
    spy.mockClear();
    expect(await s.revoke(s1.token, 'u1')).toBe(false);
    expect(await s.revoke(makeTrustValue(KH1).token, 'u1')).toBe(false);
    expect(await s.revoke(t1.token, 'u1')).toBe(false);
    expect(spy).toHaveBeenCalledTimes(3);
    expect(await dumpRedis(redis)).toEqual(before);
    expect(await s.check(s1.token, U2)).toBe(true);
    expect(await s.check(t2.token, U1)).toBe(true);
    await expectTtls();
  });
});
