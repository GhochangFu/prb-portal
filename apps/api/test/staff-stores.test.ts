// The Redis stores of the staff login (R1-07, planner decisions P4 and P12): the sessions, the
// pending state between step 1 and step 2, the tries of the password and of the second factor, the
// IP limit and the last accepted TOTP step. The clock is the clock of the test. Redis holds only
// keyed hashes, never a token, an account ID or an IP address.
import { randomBytes, randomUUID } from 'node:crypto';
import { startOwnRedis, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createStaffAttempts,
  staffAccountSubject,
  staffEmailSubject,
} from '../src/staff/session/attempts.store.js';
import { createStaffIpLimit } from '../src/staff/session/ip-limit.store.js';
import { createPendingStore } from '../src/staff/session/pending.store.js';
import {
  STAFF_TOKEN_PATTERN,
  createStaffSessionStore,
} from '../src/staff/session/staff-session.store.js';
import { createTotpStepStore } from '../src/staff/session/totp-step.store.js';

const T0 = Date.parse('2026-12-08T10:00:00.000Z');
const IPA = '203.0.113.7';
const IPB = '203.0.113.8';
const SESSION_KEY = /^staff:sess:[0-9a-f]{64}$/;

let own: OwnRedis;
let redis: Redis;
let hmacKey: string;
let nowMs = T0;
const now = (): Date => new Date(nowMs);
// The clock of the test: T0 + seconds.
function at(seconds: number): void {
  nowMs = T0 + seconds * 1000;
}

function newClient(): Redis {
  return new Redis(own.url, { maxRetriesPerRequest: 1 });
}

function sessions() {
  return createStaffSessionStore({
    redis,
    hmacKey,
    idleSeconds: 900,
    absoluteSeconds: 28800,
    now,
  });
}

function pending() {
  return createPendingStore({ redis, hmacKey, pendingSeconds: 300, now });
}

function tries(prefix: 'staff:try:pw:' | 'staff:try:2f:') {
  return createStaffAttempts({
    redis,
    hmacKey,
    prefix,
    maxFailures: 5,
    lockSeconds: 900,
    windowSeconds: 900,
    now,
  });
}

// 1 character of the token is another character of the same alphabet.
function changed(token: string): string {
  const first = token.charAt(0) === 'A' ? 'B' : 'A';
  return `${first}${token.slice(1)}`;
}

async function sessionKeys(): Promise<string[]> {
  return (await redis.keys('staff:sess:*')).filter((key) => SESSION_KEY.test(key));
}

beforeAll(async () => {
  own = await startOwnRedis();
  redis = newClient();
});

afterAll(async () => {
  redis.disconnect();
  await own.stop();
});

beforeEach(async () => {
  await redis.flushall();
  hmacKey = randomBytes(32).toString('hex');
  at(0);
});

describe('the staff sessions', () => {
  it('TC-R1-07-47 (store) the idle end: 899 s inside, 900 s outside, and a use moves it', async () => {
    const store = sessions();
    const accountId = randomUUID();
    const made = await store.create(accountId, await store.generation(accountId));
    if (made === undefined) throw new Error('no session');
    expect(made.token).toMatch(STAFF_TOKEN_PATTERN);
    at(899);
    expect(await store.use(made.token, { touch: true })).toEqual({
      accountId,
      createdAt: T0,
      lastSeenAt: T0 + 899_000,
    });
    at(1798);
    expect((await store.use(made.token, { touch: true }))?.lastSeenAt).toBe(T0 + 1_798_000);
    const keys = await sessionKeys();
    expect(keys).toHaveLength(1);
    at(2698);
    expect(await store.use(made.token, { touch: true })).toBeUndefined();
    expect(await redis.exists(...keys)).toBe(0);
  });

  it('TC-R1-07-48 (store) the absolute end: 28799 s inside, 28800 s outside', async () => {
    const store = sessions();
    const accountId = randomUUID();
    const made = await store.create(accountId, '0');
    if (made === undefined) throw new Error('no session');
    for (let seconds = 600; seconds <= 28200; seconds += 600) {
      at(seconds);
      expect((await store.use(made.token, { touch: true }))?.createdAt).toBe(T0);
    }
    at(28799);
    expect(await store.use(made.token, { touch: true })).toBeDefined();
    at(28800);
    expect(await store.use(made.token, { touch: true })).toBeUndefined();
    expect(await sessionKeys()).toEqual([]);
  });

  it('TC-R1-07-25 (store) the keys start with staff:sess: and hold no token and no account ID', async () => {
    const store = sessions();
    const accountId = randomUUID();
    const made = await store.create(accountId, await store.generation(accountId));
    if (made === undefined) throw new Error('no session');
    await store.endAll(randomUUID()); // makes a generation key
    const keys = await redis.keys('*');
    expect(keys.length).toBeGreaterThanOrEqual(3);
    for (const key of keys) {
      expect(key).toMatch(/^staff:sess:((acct|gen):)?[0-9a-f]{64}$/);
      expect(key).not.toContain(made.token);
      expect(key).not.toContain(accountId);
    }
    expect(await sessionKeys()).toHaveLength(1);
  });

  it('TC-R1-07-70 (store) endAll ends each session of the account, and a create with the old generation gives undefined', async () => {
    const store = sessions();
    const a = randomUUID();
    const b = randomUUID();
    const old = await store.generation(a);
    expect(old).toBe('0');
    const a1 = await store.create(a, old);
    const a2 = await store.create(a, old);
    const b1 = await store.create(b, await store.generation(b));
    if (a1 === undefined || a2 === undefined || b1 === undefined) throw new Error('no session');
    await store.endAll(a);
    expect(await store.use(a1.token, { touch: false })).toBeUndefined();
    expect(await store.use(a2.token, { touch: false })).toBeUndefined();
    expect((await store.use(b1.token, { touch: false }))?.accountId).toBe(b);
    expect(await store.create(a, old)).toBeUndefined();
    const next = await store.generation(a);
    expect(next).not.toBe(old);
    expect(await store.create(a, next)).toBeDefined();
    expect(await sessionKeys()).toHaveLength(2);
  });

  it('TC-R1-07-83 (store) rotate gives 1 new session and ends the others', async () => {
    const store = sessions();
    const a = randomUUID();
    const s1 = await store.create(a, '0');
    const s2 = await store.create(a, '0');
    if (s1 === undefined || s2 === undefined) throw new Error('no session');
    at(60);
    const record = await store.use(s1.token, { touch: true });
    if (record === undefined) throw new Error('no record');
    at(61);
    const rotated = await store.rotate(record, s1.token);
    if (rotated === 'refused') throw new Error('refused');
    expect(rotated.token).toMatch(STAFF_TOKEN_PATTERN);
    expect(await store.use(s1.token, { touch: false })).toBeUndefined();
    expect(await store.use(s2.token, { touch: false })).toBeUndefined();
    expect(await store.use(rotated.token, { touch: false })).toEqual({
      accountId: a,
      createdAt: T0,
      lastSeenAt: T0 + 61_000,
    });
    expect(await sessionKeys()).toHaveLength(1);
    // A rotation of a session that ended is refused, and all sessions of the account end.
    expect(await store.rotate(record, s1.token)).toBe('refused');
    expect(await store.use(rotated.token, { touch: false })).toBeUndefined();
    expect(await sessionKeys()).toEqual([]);
  });

  it('TC-R1-07-34 (store) a token of a bad form or with 1 changed character gives undefined', async () => {
    const store = sessions();
    const made = await store.create(randomUUID(), '0');
    if (made === undefined) throw new Error('no session');
    expect(await store.use(changed(made.token), { touch: true })).toBeUndefined();
    expect(await store.end(changed(made.token))).toBe(false);
    const spy = vi.spyOn(redis, 'sendCommand');
    try {
      expect(await store.use(`${made.token}A`, { touch: true })).toBeUndefined();
      expect(await store.use('not a token', { touch: true })).toBeUndefined();
      expect(await store.end('')).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect(await store.use(made.token, { touch: false })).toBeDefined();
    expect(await store.end(made.token)).toBe(true);
    expect(await store.end(made.token)).toBe(false);
  });
});

describe('the pending state between step 1 and step 2', () => {
  it('TC-R1-07-33 (store) a pending is there at 299 s and gone at 300 s', async () => {
    const store = pending();
    const accountId = randomUUID();
    const { token } = await store.create(accountId, '3');
    expect(token).toMatch(STAFF_TOKEN_PATTERN);
    const keys = await redis.keys('staff:pend:*');
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^staff:pend:[0-9a-f]{64}$/);
    expect(keys[0]).not.toContain(token);
    at(299);
    expect(await store.read(token)).toEqual({
      accountId,
      createdAt: T0,
      generation: '3',
      enrolStarted: false,
    });
    at(300);
    expect(await store.read(token)).toBeUndefined();
    expect(await redis.keys('staff:pend:*')).toEqual([]);
  });

  it('TC-R1-07-39 (store) markEnrolStarted is true 1 time', async () => {
    const store = pending();
    const { token } = await store.create(randomUUID(), '0');
    expect(await store.markEnrolStarted(token)).toBe(true);
    expect(await store.markEnrolStarted(token)).toBe(false);
    expect((await store.read(token))?.enrolStarted).toBe(true);
    const other = await store.create(randomUUID(), '0');
    expect((await store.read(other.token))?.enrolStarted).toBe(false);
    await store.end(other.token);
    expect(await store.markEnrolStarted(other.token)).toBe(false);
    expect(await store.read(other.token)).toBeUndefined();
  });

  it('TC-R1-07-34 (store) a pending token of a bad form or with 1 changed character gives undefined', async () => {
    const store = pending();
    const { token } = await store.create(randomUUID(), '0');
    expect(await store.read(changed(token))).toBeUndefined();
    expect(await store.read(randomBytes(32).toString('base64url'))).toBeUndefined();
    const spy = vi.spyOn(redis, 'sendCommand');
    try {
      expect(await store.read(`${token}A`)).toBeUndefined();
      expect(await store.read('not a token')).toBeUndefined();
      expect(await store.markEnrolStarted('')).toBe(false);
      await store.end('x');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect(await store.read(token)).toBeDefined();
  });
});

describe('the tries and the IP limit', () => {
  it('TC-R1-07-21 (store) 5 failures lock for 900 s from the fifth: Retry-After 899, 1, then allowed', async () => {
    const store = tries('staff:try:pw:');
    const subject = staffAccountSubject(randomUUID());
    for (let seconds = 0; seconds < 5; seconds += 1) {
      at(seconds);
      expect(await store.take(subject)).toEqual({ allowed: true });
      expect(await store.fail(subject)).toEqual({ locked: seconds === 4 });
    }
    at(5);
    expect(await store.lockedSeconds(subject)).toBe(899);
    expect(await store.take(subject)).toEqual({ allowed: false, retryAfterSeconds: 899 });
    at(903);
    expect(await store.lockedSeconds(subject)).toBe(1);
    expect(await store.take(subject)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    at(904);
    expect(await store.lockedSeconds(subject)).toBe(0);
    expect(await store.take(subject)).toEqual({ allowed: true });
    const [key] = await redis.keys('staff:try:pw:*');
    if (key === undefined) throw new Error('no key');
    expect(key).toMatch(/^staff:try:pw:[0-9a-f]{64}$/);
    expect(await redis.hget(key, 'count')).toBe('1');
    await store.succeed(subject);
    expect(await redis.hget(key, 'count')).toBeNull();
    expect(await store.lockedSeconds(staffEmailSubject('nobody@prb.example.test'))).toBe(0);
  });

  it('TC-R1-07-32 (store) the 2 prefixes have their own counts', async () => {
    const password = tries('staff:try:pw:');
    const secondFactor = tries('staff:try:2f:');
    const subject = staffAccountSubject(randomUUID());
    for (let count = 0; count < 5; count += 1) {
      await secondFactor.take(subject);
      await secondFactor.fail(subject);
    }
    expect((await secondFactor.take(subject)).allowed).toBe(false);
    expect(await secondFactor.lockedSeconds(subject)).toBe(900);
    expect(await password.lockedSeconds(subject)).toBe(0);
    expect(await password.take(subject)).toEqual({ allowed: true });
    expect(await redis.keys('staff:try:2f:*')).toHaveLength(1);
    expect(await redis.keys('staff:try:pw:*')).toHaveLength(1);
    // The subject of an e-mail address is not the subject of an account.
    expect(staffEmailSubject('sa1@prb.example.test')).toBe('email:sa1@prb.example.test');
    expect(staffAccountSubject('x')).toBe('account:x');
  });

  it('TC-R1-46-44 (store) the second-factor store gives its state and clears it', async () => {
    const store = tries('staff:try:2f:');
    const subject = staffAccountSubject(randomUUID());
    const other = staffAccountSubject(randomUUID());
    at(0);
    expect(await store.state(subject)).toEqual({ lockedSeconds: 0, failures: 0 });
    for (let count = 0; count < 3; count += 1) {
      await store.take(subject);
      await store.fail(subject);
    }
    expect(await store.state(subject)).toEqual({ lockedSeconds: 0, failures: 3 });
    for (let count = 0; count < 2; count += 1) {
      await store.take(subject);
      await store.fail(subject);
    }
    for (let count = 0; count < 2; count += 1) {
      await store.take(other);
      await store.fail(other);
    }
    at(100);
    expect(await store.state(subject)).toEqual({ lockedSeconds: 800, failures: 5 });
    at(899);
    expect((await store.state(other)).failures).toBe(2);
    at(900);
    expect((await store.state(other)).failures).toBe(0);
    at(100);
    await store.clear(subject);
    expect(await store.state(subject)).toEqual({ lockedSeconds: 0, failures: 0 });
    expect(await store.lockedSeconds(subject)).toBe(0);
    expect(await redis.keys('staff:try:2f:*')).toHaveLength(1);
  });

  it('TC-R1-07-22 (store) 20 requests of 1 IP address pass, the 21st does not, another address passes, +600 s passes', async () => {
    const limit = createStaffIpLimit({ redis, hmacKey, limit: 20, windowSeconds: 600, now });
    for (let count = 0; count < 20; count += 1) {
      expect(await limit.take(IPA)).toEqual({ allowed: true });
    }
    expect(await limit.take(IPA)).toEqual({ allowed: false, retryAfterSeconds: 600 });
    expect(await limit.take(IPB)).toEqual({ allowed: true });
    at(599);
    expect(await limit.take(IPA)).toEqual({ allowed: false, retryAfterSeconds: 1 });
    at(600);
    expect(await limit.take(IPA)).toEqual({ allowed: true });
    const keys = await redis.keys('*');
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).toMatch(/^staff:ip:[0-9a-f]{64}$/);
      expect(key).not.toContain(IPA);
    }
  });

  it('TC-R1-07-22 (store /64) 2 IPv6 addresses of 1 /64 share the count, and an IPv4 address keeps its own count', async () => {
    const limit = createStaffIpLimit({ redis, hmacKey, limit: 2, windowSeconds: 600, now });
    expect(await limit.take('2001:db8:1:2::1')).toEqual({ allowed: true });
    expect(await limit.take('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toEqual({ allowed: true });
    expect(await limit.take('2001:db8:1:2::ffff')).toEqual({
      allowed: false,
      retryAfterSeconds: 600,
    });
    // Another /64 has its own count.
    expect(await limit.take('2001:db8:1:3::1')).toEqual({ allowed: true });
    // An IPv4 address and its IPv4-mapped IPv6 form share 1 count; another IPv4 address does not.
    expect(await limit.take(IPA)).toEqual({ allowed: true });
    expect(await limit.take(`::ffff:${IPA}`)).toEqual({ allowed: true });
    expect(await limit.take(IPA)).toEqual({ allowed: false, retryAfterSeconds: 600 });
    expect(await limit.take(IPB)).toEqual({ allowed: true });
    expect(await redis.keys('*')).toHaveLength(4);
  });
});

describe('the last accepted TOTP step', () => {
  it('TC-R1-07-29 (store) a step is accepted 1 time, and no earlier step after it', async () => {
    const steps = createTotpStepStore({ redis, hmacKey });
    const a = randomUUID();
    const b = randomUUID();
    expect(await steps.accept(a, 100)).toBe(true);
    expect(await steps.accept(a, 100)).toBe(false);
    expect(await steps.accept(a, 99)).toBe(false);
    expect(await steps.accept(a, 101)).toBe(true);
    expect(await steps.accept(b, 100)).toBe(true);
    const keys = await redis.keys('*');
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).toMatch(/^staff:totp:step:[0-9a-f]{64}$/);
      expect(key).not.toContain(a);
      expect(await redis.ttl(key)).toBeGreaterThan(590);
      expect(await redis.ttl(key)).toBeLessThanOrEqual(600);
    }
  });

  it('TC-R1-07-29 [clear] clear removes the stored step of 1 account only', async () => {
    const steps = createTotpStepStore({ redis, hmacKey });
    const a = randomUUID();
    const b = randomUUID();
    expect(await steps.accept(a, 100)).toBe(true);
    expect(await steps.accept(b, 100)).toBe(true);
    await steps.clear(a);
    expect(await redis.keys('*')).toHaveLength(1);
    // After clear, the same step of a is accepted again; b keeps its step.
    expect(await steps.accept(a, 100)).toBe(true);
    expect(await steps.accept(b, 100)).toBe(false);
    // A clear with no stored step changes nothing.
    await steps.clear(randomUUID());
    expect(await redis.keys('*')).toHaveLength(2);
  });

  it('TC-R1-07-30 (store) 2 accepts of the same step at the same time: exactly 1 is true', async () => {
    const other = newClient();
    try {
      const first = createTotpStepStore({ redis, hmacKey });
      const second = createTotpStepStore({ redis: other, hmacKey });
      for (let step = 1000; step < 1010; step += 1) {
        const accountId = randomUUID();
        const results = await Promise.all([
          first.accept(accountId, step),
          second.accept(accountId, step),
        ]);
        expect(results.filter(Boolean)).toHaveLength(1);
      }
    } finally {
      other.disconnect();
    }
  });
});
