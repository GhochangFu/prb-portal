// The Redis store of the login limit (R1-46, brief D1 and D5): a pair counter (subject and IP
// address) with a growing delay, and an account counter (subject from all IP addresses) with a short
// fixed lock. The clock is the clock of the test. Redis holds only keyed hashes.
import { startOwnRedis, dumpRedis, testPassword, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  auditLockOnce,
  createLoginLimit,
  loginLimitKeys,
  loginLimitMarkKey,
  type LimitTake,
  type LoginLimit,
} from '../src/common/login-limit/login-limit.store.js';

const T0 = Date.parse('2026-12-08T10:00:00.000Z');
const IPA = '203.0.113.7';
const IPB = '203.0.113.8';
const IPC = '203.0.113.9';
const PREFIX = 'login:lim:';
const S = 'account:s1';
const S2 = 'account:s2';
const S3 = 'login:9876500009';
const KEY_NAME = /^login:lim:[ap]:[0-9a-f]{64}$/;
const NO_LOCK: LimitTake = { allowed: true, locks: [] };

let own: OwnRedis;
let redis: Redis;
let hmacKey: string;
let nowMs = T0;
const now = (): Date => new Date(nowMs);
// The clock of the test: T0 + seconds. The seconds can have a fraction.
function at(seconds: number): void {
  nowMs = T0 + Math.round(seconds * 1000);
}

function ipn(n: number): string {
  return `198.51.100.${String(n)}`;
}

// The store with the default settings (5, 60, 900, 20, 60, 900).
function store(key: string = hmacKey): LoginLimit {
  return createLoginLimit({
    redis,
    hmacKey: key,
    prefix: PREFIX,
    maxFailures: 5,
    delayBaseSeconds: 60,
    lockSeconds: 900,
    accountMaxFailures: 20,
    accountLockSeconds: 60,
    windowSeconds: 900,
    now,
  });
}

function keys(subject: string, ip: string): { account: string; pair: string; claim: string } {
  return loginLimitKeys({ hmacKey, prefix: PREFIX }, subject, ip);
}

async function count(key: string): Promise<string | null> {
  return redis.hget(key, 'count');
}

async function takes(limit: LoginLimit, subject: string, ip: string, n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) await limit.take(subject, ip);
}

function pairLock(seconds: number): LimitTake {
  return { allowed: true, locks: [{ scope: 'account_ip', seconds }] };
}

function accountLock(seconds: number): LimitTake {
  return { allowed: true, locks: [{ scope: 'account', seconds }] };
}

function refused(retryAfterSeconds: number): LimitTake {
  return { allowed: false, retryAfterSeconds };
}

beforeAll(async () => {
  own = await startOwnRedis();
  redis = new Redis(own.url, { maxRetriesPerRequest: 1 });
  hmacKey = testPassword('login-limit');
});

afterAll(async () => {
  redis.disconnect();
  await own.stop();
});

beforeEach(async () => {
  await redis.flushall();
  at(0);
});

describe('login limit store: take', () => {
  it('TC-R1-46-02 the 5th take sets a delay of 60 s, and a refused take changes nothing', async () => {
    const limit = store();
    for (const second of [0, 1, 2, 3]) {
      at(second);
      expect(await limit.take(S, IPA)).toEqual(NO_LOCK);
    }
    at(4);
    expect(await limit.take(S, IPA)).toEqual(pairLock(60));
    at(4.001);
    expect(await limit.take(S, IPA)).toEqual(refused(60));
    at(63.001);
    expect(await limit.take(S, IPA)).toEqual(refused(1));
    at(63.999);
    expect(await limit.take(S, IPA)).toEqual(refused(1));

    const { account, pair } = keys(S, IPA);
    expect(await count(pair)).toBe('5');
    expect(await count(account)).toBe('5');
    expect(await redis.hget(pair, 'delayedUntil')).toBe(String(T0 + 64000));

    at(64);
    expect(await limit.take(S, IPA)).toEqual(pairLock(120));
  });

  it('TC-R1-46-03 the delay grows to the cap, and the counter is forgotten 900 s after the end of the last delay', async () => {
    const { account, pair } = keys(S, IPA);
    const checkTtl = async (): Promise<void> => {
      const accountTtl = await redis.ttl(account);
      const pairTtl = await redis.ttl(pair);
      for (const ttl of [accountTtl, pairTtl]) {
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(1860);
      }
      expect(accountTtl).toBeGreaterThanOrEqual(pairTtl);
    };
    // The same steps for both runs: 5 takes at T0, then 1 take at the end of each delay.
    const run = async (limit: LoginLimit): Promise<void> => {
      at(0);
      for (let i = 0; i < 5; i += 1) {
        await limit.take(S, IPA);
        await checkTtl();
      }
      const delays: LimitTake[] = [];
      for (const second of [60, 180, 420, 900, 1800]) {
        at(second);
        delays.push(await limit.take(S, IPA));
        await checkTtl();
      }
      expect(delays).toEqual([120, 240, 480, 900, 900].map(pairLock));
    };

    // (a) 899 s after the end of the last delay (T0+2700): take 11.
    const limit = store();
    await run(limit);
    at(3599);
    expect(await limit.take(S, IPA)).toEqual(pairLock(900));
    expect(await count(pair)).toBe('11');
    await checkTtl();

    // (b) 900 s after the end of the last delay: the counter is forgotten.
    await redis.flushall();
    await run(limit);
    at(3600);
    expect(await limit.take(S, IPA)).toEqual(NO_LOCK);
    expect(await count(pair)).toBe('1');
    await checkTtl();
  });

  it('TC-R1-46-04 a counter is forgotten after 900 s with no try', async () => {
    const limit = store();
    const fourTakes = async (subject: string): Promise<void> => {
      for (const second of [0, 1, 2, 3]) {
        at(second);
        await limit.take(subject, IPA);
      }
    };

    // (a) 899 s after the last take: take 5.
    await fourTakes('login:9876500101');
    at(902);
    expect(await limit.take('login:9876500101', IPA)).toEqual(pairLock(60));

    // (b) 900 s after the last take: take 1 of a new window.
    await fourTakes('login:9876500102');
    at(903);
    expect(await limit.take('login:9876500102', IPA)).toEqual(NO_LOCK);
    for (let i = 0; i < 3; i += 1) {
      expect(await limit.take('login:9876500102', IPA)).toEqual(NO_LOCK);
    }

    // (c) The account counter: take 20 at T0+899 sets the lock; at T0+900 it is take 1.
    const accountRun = async (subject: string, last: number): Promise<LimitTake> => {
      at(0);
      for (let n = 1; n <= 19; n += 1) await limit.take(subject, ipn(n));
      at(last);
      return limit.take(subject, ipn(20));
    };
    expect(await accountRun('login:9876500103', 899)).toEqual(accountLock(60));
    expect(await accountRun('login:9876500104', 900)).toEqual(NO_LOCK);
    expect(await count(keys('login:9876500104', IPA).account)).toBe('1');
  });

  it('TC-R1-46-05 the 20th take locks the account for 60 s, and an attacker gets at most 80 takes in 1 hour', async () => {
    const limit = store();

    // (a)
    for (let n = 1; n <= 19; n += 1) expect(await limit.take(S, ipn(n))).toEqual(NO_LOCK);
    expect(await limit.take(S, ipn(20))).toEqual(accountLock(60));
    at(1);
    expect(await limit.take(S, ipn(21))).toEqual(refused(59));
    expect(await limit.take(S, ipn(1))).toEqual(refused(59));
    at(59.5);
    expect(await limit.take(S, ipn(22))).toEqual(refused(1));
    at(60);
    expect(await limit.take(S, ipn(23))).toEqual(accountLock(60));
    for (let n = 1; n <= 23; n += 1) {
      expect(await redis.hexists(keys(S, ipn(n)).pair, 'delayedUntil')).toBe(0);
    }

    // (b) A new subject: a new IP address for each try, as fast as the store allows.
    let address = 0;
    const nextIp = (): string => {
      address += 1;
      return `10.${String(address >> 16)}.${String((address >> 8) & 255)}.${String(address & 255)}`;
    };
    let allowed = 0;
    for (let second = 0; second <= 3600; second += 1) {
      at(second);
      for (let i = 0; i < 1000; i += 1) {
        const result = await limit.take(S3, nextIp());
        if (!result.allowed) break;
        allowed += 1;
      }
    }
    expect(allowed).toBe(80);
    expect(allowed).toBeLessThanOrEqual(100);
  });

  it('TC-R1-46-06 a pair delay is for 1 subject and 1 IP address, and the account lock is for all IP addresses', async () => {
    const limit = store();
    await takes(limit, S, IPA, 5);
    at(10);
    expect(await limit.take(S, IPB)).toEqual(NO_LOCK);
    expect(await limit.take(S2, IPA)).toEqual(NO_LOCK);
    at(11);
    for (let n = 1; n <= 13; n += 1) expect(await limit.take(S, ipn(n))).toEqual(NO_LOCK);
    expect(await limit.take(S, ipn(14))).toEqual(accountLock(60));
    at(20);
    expect(await limit.take(S, IPA)).toEqual(refused(51));
    at(61);
    expect(await limit.take(S, IPA)).toEqual(refused(10));
    expect(await limit.take(S, IPB)).toEqual(refused(10));
  });

  it('TC-R1-46-09 takes at the same time cannot pass the limit', async () => {
    const limit = store();
    for (let run = 0; run < 20; run += 1) {
      // (a) 1 subject and 1 IP address.
      const pairSubject = `login:pair-${String(run)}`;
      const pairResults = await Promise.all(
        Array.from({ length: 10 }, () => limit.take(pairSubject, IPA)),
      );
      expect(pairResults.filter((result) => result.allowed)).toHaveLength(5);
      expect(pairResults.filter((result) => !result.allowed)).toEqual(
        Array.from({ length: 5 }, () => refused(60)),
      );
      expect(await count(keys(pairSubject, IPA).pair)).toBe('5');

      // (b) 1 subject and 30 IP addresses.
      const accountSubject = `login:account-${String(run)}`;
      const accountResults = await Promise.all(
        Array.from({ length: 30 }, (_, i) => limit.take(accountSubject, ipn(i + 1))),
      );
      expect(accountResults.filter((result) => result.allowed)).toHaveLength(20);
      expect(accountResults.filter((result) => !result.allowed)).toEqual(
        Array.from({ length: 10 }, () => refused(60)),
      );
      expect(await count(keys(accountSubject, IPA).account)).toBe('20');
    }
  });

  it('TC-R1-46-10 Redis holds only keyed hashes', async () => {
    const kh1 = testPassword('kh1');
    const kh2 = testPassword('kh2');
    const first = store(kh1);
    for (const subject of ['account:u1', 'login:9876500003']) {
      for (const ip of ['203.0.113.7', '2001:db8:1:2::1']) await takes(first, subject, ip, 5);
    }
    const dump = await dumpRedis(redis);
    for (const text of ['u1', '9876500003', '203.0.113.7', '2001:db8', '198.51.100', 'account:']) {
      expect(dump.includes(text)).toBe(false);
    }
    const kh1Keys = await redis.keys('*');
    expect(kh1Keys).toHaveLength(6);
    for (const key of kh1Keys) expect(key).toMatch(KEY_NAME);

    await store(kh2).take('account:u1', '203.0.113.7');
    const kh2Keys = (await redis.keys('*')).filter((key) => !kh1Keys.includes(key));
    expect(kh2Keys).toHaveLength(2);

    const names = loginLimitKeys({ hmacKey: kh1, prefix: PREFIX }, 'account:u1', '203.0.113.7');
    expect(kh1Keys).toContain(names.account);
    expect(kh1Keys).toContain(names.pair);
  });
});

describe('login limit store: succeed, state, unlock, claim', () => {
  it('TC-R1-46-07 a right password clears the account counter and the pair counter of its IP address only', async () => {
    const limit = store();
    await takes(limit, S, IPB, 5);
    at(1);
    await takes(limit, S, IPA, 3);
    at(2);
    await limit.succeed(S, IPA);
    expect(await limit.state(S)).toEqual({ lockedSeconds: 0, failures: 0 });
    expect(await redis.exists(keys(S, IPA).pair)).toBe(0);

    at(3);
    for (let i = 0; i < 4; i += 1) expect(await limit.take(S, IPA)).toEqual(NO_LOCK);
    expect(await limit.take(S, IPB)).toEqual(refused(57));
    expect(await limit.state(S)).toEqual({ lockedSeconds: 0, failures: 4 });
    expect(await limit.lockActive(S)).toBe(true);
  });

  it('TC-R1-46-72 (store) delayedSeconds gives the rest of the latest pair delay of the subject', async () => {
    const limit = store();
    expect(await limit.delayedSeconds(S)).toBe(0);
    await takes(limit, S, IPA, 5);
    at(10);
    expect(await limit.delayedSeconds(S)).toBe(50);
    // The account counter does not have the pair delay.
    expect(await limit.state(S)).toEqual({ lockedSeconds: 0, failures: 5 });
    // A right password from another IP address keeps the delay of IPA (pairUntil stays).
    at(11);
    await limit.succeed(S, IPB);
    expect(await limit.state(S)).toEqual({ lockedSeconds: 0, failures: 0 });
    expect(await limit.delayedSeconds(S)).toBe(49);
    expect(await limit.take(S, IPA)).toEqual(refused(49));
    at(59.5);
    expect(await limit.delayedSeconds(S)).toBe(1);
    at(60);
    expect(await limit.delayedSeconds(S)).toBe(0);
    // The unlock clears it.
    await takes(limit, S2, IPA, 5);
    expect(await limit.delayedSeconds(S2)).toBe(60);
    expect(await limit.unlockAll(S2)).toBe(true);
    expect(await limit.delayedSeconds(S2)).toBe(0);
  });

  it('TC-R1-46-73 (store) 1 audit mark for each subject, scope and window', async () => {
    const limit = store();
    const first = await limit.markLock(S, 'account_ip');
    expect(first).toBeDefined();
    expect(await limit.markLock(S, 'account_ip')).toBeUndefined();
    expect(await limit.markLock(S, 'account')).toBeDefined();
    expect(await limit.markLock(S2, 'account_ip')).toBeDefined();
    at(899.999);
    expect(await limit.markLock(S, 'account_ip')).toBeUndefined();
    at(900);
    const second = await limit.markLock(S, 'account_ip');
    expect(second).toBeDefined();
    // The release of an old mark does not delete the new mark.
    await first?.release();
    expect(await limit.markLock(S, 'account_ip')).toBeUndefined();
    await second?.release();
    expect(await limit.markLock(S, 'account_ip')).toBeDefined();
    // The unlock deletes the 2 marks of the subject.
    at(901);
    expect(await limit.markLock(S, 'account')).toBeDefined();
    await limit.unlockAll(S);
    expect(await limit.markLock(S, 'account_ip')).toBeDefined();
    expect(await limit.markLock(S, 'account')).toBeDefined();
    // The key names are keyed hashes with a TTL of the window and 60 s at most.
    const names = await redis.keys('login:lim:m:*');
    expect(names.sort()).toEqual(
      [
        loginLimitMarkKey({ hmacKey, prefix: PREFIX }, S, 'account_ip'),
        loginLimitMarkKey({ hmacKey, prefix: PREFIX }, S, 'account'),
        loginLimitMarkKey({ hmacKey, prefix: PREFIX }, S2, 'account_ip'),
      ].sort(),
    );
    for (const name of names) {
      expect(name).toMatch(/^login:lim:m:[0-9a-f]{64}$/);
      const ttl = await redis.ttl(name);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(960);
    }
    expect(await dumpRedis(redis)).not.toContain('s1');

    // auditLockOnce: the write runs for the first lock only; a failed write frees the mark.
    let writes = 0;
    const write = (): Promise<void> => {
      writes += 1;
      return Promise.resolve();
    };
    expect(await auditLockOnce(limit, S3, 'account', write)).toBe(true);
    expect(await auditLockOnce(limit, S3, 'account', write)).toBe(false);
    expect(writes).toBe(1);
    const failing = (): Promise<void> => Promise.reject(new Error('audit_failed'));
    await expect(auditLockOnce(limit, S3, 'account_ip', failing)).rejects.toThrow('audit_failed');
    expect(await auditLockOnce(limit, S3, 'account_ip', write)).toBe(true);
    expect(writes).toBe(2);
  });

  it('TC-R1-46-08 the unlock clears each pair counter of the subject with the epoch, and scans no key', async () => {
    const limit = store();
    await takes(limit, S, IPA, 5);
    at(60);
    await takes(limit, S, IPA, 1);
    await takes(limit, S, IPB, 3);
    for (let n = 1; n <= 11; n += 1) await limit.take(S, ipn(n));
    await takes(limit, S2, IPA, 5);
    expect(await limit.state(S)).toEqual({ lockedSeconds: 60, failures: 20 });

    const scan = vi.spyOn(redis, 'scan');
    const keysCall = vi.spyOn(redis, 'keys');
    at(65);
    expect(await limit.unlockAll(S)).toBe(true);
    expect(await limit.state(S)).toEqual({ lockedSeconds: 0, failures: 0 });
    expect(await limit.lockActive(S)).toBe(false);
    expect(await limit.unlockAll(S)).toBe(false);

    expect(await limit.take(S, IPA)).toEqual(NO_LOCK);
    expect(await count(keys(S, IPA).pair)).toBe('1');
    expect(await limit.take(S, IPB)).toEqual(NO_LOCK);
    expect(await limit.take(S, IPB)).toEqual(NO_LOCK);
    expect(await count(keys(S, IPB).pair)).toBe('2');
    expect(await limit.take(S2, IPA)).toEqual(refused(55));
    expect(scan).not.toHaveBeenCalled();
    expect(keysCall).not.toHaveBeenCalled();
    scan.mockRestore();
    keysCall.mockRestore();
  });

  it('TC-R1-46-08 (claim) 2 claims of 1 subject at the same time give 1 claim', async () => {
    const limit = store();
    const claimKey = keys(S, IPA).claim;
    expect(claimKey).toMatch(/^login:lim:u:[0-9a-f]{64}$/);

    const claims = await Promise.all([limit.claimUnlock(S), limit.claimUnlock(S)]);
    const given = claims.filter((claim) => claim !== undefined);
    expect(given).toHaveLength(1);
    const ttl = await redis.ttl(claimKey);
    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(10);

    const [first] = given;
    await first?.release();
    const second = await limit.claimUnlock(S);
    expect(second).toBeDefined();
    await first?.release();
    expect(await redis.exists(claimKey)).toBe(1);
  });
});

describe('login limit store: trusted take (R1-70)', () => {
  it('TC-R1-70-07 a trusted take passes the account lock, counts, and obeys the pair delay', async () => {
    const limit = store();
    for (let n = 1; n <= 20; n += 1) await limit.take(S, ipn(n));
    const { account, pair } = keys(S, IPA);

    at(1);
    // (a) No flag: the account lock refuses.
    expect(await limit.take(S, IPA)).toEqual(refused(59));
    expect(await count(account)).toBe('20');

    // (b) Trusted: allowed, counted, and a new account lock.
    expect(await limit.take(S, IPA, { trusted: true })).toEqual({
      allowed: true,
      locks: [{ scope: 'account', seconds: 60 }],
      passedAccountLock: true,
    });
    expect(await count(account)).toBe('21');
    expect(await redis.hget(account, 'lockedUntil')).toBe(String(T0 + 61000));

    // (c) 4 more trusted takes: the 5th of the pair sets the pair delay.
    let last: LimitTake | undefined;
    for (let i = 0; i < 4; i += 1) {
      last = await limit.take(S, IPA, { trusted: true });
      expect(last.allowed).toBe(true);
    }
    expect(last).toEqual({
      allowed: true,
      locks: [
        { scope: 'account_ip', seconds: 60 },
        { scope: 'account', seconds: 60 },
      ],
      passedAccountLock: true,
    });
    expect(await count(pair)).toBe('5');

    // (d) The pair delay refuses a trusted take; no count changes.
    expect(await limit.take(S, IPA, { trusted: true })).toEqual(refused(60));
    expect(await count(pair)).toBe('5');
    expect(await count(account)).toBe('25');

    // (e) Trusted from another address.
    expect((await limit.take(S, IPB, { trusted: true })).allowed).toBe(true);
    expect(await count(account)).toBe('26');

    // (f) After the lock, a take with no flag: take 27 sets a new account lock.
    at(80);
    expect(await limit.take(S, IPC)).toStrictEqual({
      allowed: true,
      locks: [{ scope: 'account', seconds: 60 }],
    });
    expect(await count(account)).toBe('27');

    // A trusted take of a subject with no lock.
    expect(await limit.take(S2, IPA, { trusted: true })).toStrictEqual({
      allowed: true,
      locks: [],
    });
  });
});
