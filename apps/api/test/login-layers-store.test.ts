// The 2 layers of the login limit of the candidates (R1-72): each login text has its own visible
// subject (it gives 429), and the account (or a decoy of a text with no account) has the hidden
// subject. 1 try takes 1 count on each layer. The clock is the clock of the test. Redis holds only
// keyed hashes.
import { parseLogin } from '@prb/accounts';
import { dumpRedis, startOwnRedis, testPassword, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accountSubjects,
  decoySubject,
  loginSubjects,
  mergeLocks,
  takeLayers,
  type LayerTake,
  type LoginSubjects,
} from '../src/account/session/login-attempts.store.js';
import {
  createLoginLimit,
  loginLimitKeys,
  type LoginLimit,
} from '../src/common/login-limit/login-limit.store.js';
import { subjectsOf } from './login-lock-world.js';

const T0 = Date.parse('2026-12-08T10:00:00.000Z');
const IPA = '203.0.113.7';
const IPB = '203.0.113.8';
const IPC = '203.0.113.9';
const PREFIX = 'login:lim:';
const VM = 'login:9876500001';
const VR = 'login:WBPRB26R0000001';
const H = 'account:u1';
const KEY_NAME = /^login:lim:[apm]:[0-9a-f]{64}$/;
const NO_LOCK: LayerTake = { allowed: true, locks: [] };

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

// The subjects of a login text of the account u1.
function L(visible: string): LoginSubjects {
  return { visible, hidden: H };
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

describe('the 2 layers of the login limit (store)', () => {
  it('TC-R1-72-01 each login text has its own visible subject, and the hidden subject is the account or a decoy of the text', () => {
    const mobile = { visible: 'login:9876500001', hidden: 'account:u1' };
    const registration = { visible: 'login:WBPRB26R0000001', hidden: 'account:u1' };
    expect(loginSubjects(parseLogin('9876500001'), 'u1')).toEqual(mobile);
    expect(loginSubjects(parseLogin('WBPRB26R0000001'), 'u1')).toEqual(registration);
    for (const text of ['+91 98765 00001', '+919876500001']) {
      expect(loginSubjects(parseLogin(text), 'u1')).toEqual(mobile);
    }
    expect(loginSubjects(parseLogin('wbprb26r0000001'), 'u1')).toEqual(registration);

    const unknown = loginSubjects(parseLogin('9876500003'));
    expect(unknown.visible).toBe('login:9876500003');
    expect(unknown.hidden).not.toBe(unknown.visible);
    expect(unknown.hidden.startsWith('account:')).toBe(false);
    expect(loginSubjects(parseLogin('9876500003')).hidden).toBe(unknown.hidden);
    const hidden = ['9876500003', '9876500004', 'WBPRB26R0000009'].map(
      (text) => loginSubjects(parseLogin(text)).hidden,
    );
    expect(new Set(hidden).size).toBe(3);
    expect(decoySubject(parseLogin('9876500003'))).toBe(unknown.hidden);

    // The ID comes from the argument only.
    expect(loginSubjects(parseLogin('9876500001'), 'u9').hidden).toBe('account:u9');
    expect(
      accountSubjects({ id: 'u1', mobile: '9876500001', registrationNo: 'WBPRB26R0000001' }),
    ).toEqual(['account:u1', 'login:9876500001', 'login:WBPRB26R0000001']);
    expect(
      mergeLocks(
        [{ scope: 'account_ip', seconds: 120 }],
        [
          { scope: 'account_ip', seconds: 60 },
          { scope: 'account', seconds: 60 },
        ],
      ),
    ).toEqual([
      { scope: 'account_ip', seconds: 120 },
      { scope: 'account', seconds: 60 },
    ]);
  });

  it('TC-R1-72-02 a refusal of the hidden layer is not a refusal of the login layer', async () => {
    const limit = store();
    for (let i = 1; i <= 4; i += 1) expect(await takeLayers(limit, L(VM), IPA)).toEqual(NO_LOCK);
    expect(await takeLayers(limit, L(VM), IPA)).toEqual({
      allowed: true,
      locks: [{ scope: 'account_ip', seconds: 60 }],
    });

    at(1);
    const hidden = await takeLayers(limit, L(VR), IPA);
    expect(hidden).toEqual({ allowed: false, refusedBy: 'account', locks: [] });
    expect(hidden).not.toHaveProperty('retryAfterSeconds');
    expect(await count(keys(VR, IPA).pair)).toBe('1');
    expect(await count(keys(H, IPA).pair)).toBe('5');
    expect(await count(keys(H, IPA).account)).toBe('5');

    const before = await dumpRedis(redis);
    const spy = vi.spyOn(redis, 'sendCommand');
    try {
      expect(await takeLayers(limit, L(VM), IPA)).toEqual({
        allowed: false,
        refusedBy: 'login',
        retryAfterSeconds: 59,
      });
      const names = spy.mock.calls.map(
        ([command]) => (command as unknown as { name: string }).name,
      );
      expect(names.filter((name) => name === 'evalsha')).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    expect(await dumpRedis(redis)).toBe(before);

    at(60);
    expect(await takeLayers(limit, L(VR), IPA)).toEqual({
      allowed: true,
      locks: [{ scope: 'account_ip', seconds: 120 }],
    });
  });

  it('TC-R1-72-03 2 texts do not give more password checks than 1 subject', async () => {
    let address = 0;
    const nextIp = (): string => {
      address += 1;
      return `10.${String(address >> 16)}.${String((address >> 8) & 255)}.${String(address & 255)}`;
    };
    // (a) The 2 texts of 1 account, a new address for each try.
    const limit = store();
    let allowed = 0;
    let tries = 0;
    for (let second = 0; second <= 3600; second += 1) {
      at(second);
      for (let i = 0; i < 1000; i += 1) {
        tries += 1;
        const result = await takeLayers(limit, L(tries % 2 === 1 ? VM : VR), nextIp());
        if (!result.allowed) break;
        allowed += 1;
      }
    }
    expect(allowed).toBeLessThanOrEqual(80);

    // (b) 1 subject in a second key space.
    const one = store(testPassword('login-limit-one'));
    let allowedOne = 0;
    for (let second = 0; second <= 3600; second += 1) {
      at(second);
      for (let i = 0; i < 1000; i += 1) {
        const result = await one.take('login:9876500009', nextIp());
        if (!result.allowed) break;
        allowedOne += 1;
      }
    }
    expect(allowed).toBeLessThanOrEqual(allowedOne);

    // (c) 1 IP address: the hidden delay refuses the other text, and its own delay comes after 5.
    await redis.flushall();
    at(0);
    for (let i = 0; i < 5; i += 1) expect((await takeLayers(limit, L(VM), IPA)).allowed).toBe(true);
    for (let i = 1; i <= 5; i += 1) {
      const result = await takeLayers(limit, L(VR), IPA);
      expect(result).toMatchObject({ allowed: false, refusedBy: 'account' });
      if (i === 5) {
        expect(result).toEqual({
          allowed: false,
          refusedBy: 'account',
          locks: [{ scope: 'account_ip', seconds: 60 }],
        });
      }
    }
    expect(await count(keys(VR, IPA).pair)).toBe('5');
    expect(await takeLayers(limit, L(VR), IPA)).toEqual({
      allowed: false,
      refusedBy: 'login',
      retryAfterSeconds: 60,
    });
  });

  it('TC-R1-72-04 takes of 2 texts at the same time cannot pass the limit of the account', async () => {
    const limit = store();
    for (let run = 0; run < 20; run += 1) {
      // (a) 1 IP address.
      await redis.flushall();
      const results = await Promise.all([
        ...Array.from({ length: 10 }, () => takeLayers(limit, L(VM), IPA)),
        ...Array.from({ length: 10 }, () => takeLayers(limit, L(VR), IPA)),
      ]);
      const refusedBy = (layer: string) =>
        results.filter((result) => !result.allowed && result.refusedBy === layer);
      expect(results.filter((result) => result.allowed)).toHaveLength(5);
      expect(refusedBy('login')).toHaveLength(10);
      // 5 for each text.
      expect(
        results.slice(0, 10).filter((result) => !result.allowed && result.refusedBy === 'login'),
      ).toHaveLength(5);
      expect(refusedBy('account')).toHaveLength(5);
      expect(await count(keys(VM, IPA).pair)).toBe('5');
      expect(await count(keys(VR, IPA).pair)).toBe('5');
      expect(await count(keys(H, IPA).pair)).toBe('5');

      // (b) 30 IP addresses.
      await redis.flushall();
      const spread = await Promise.all(
        Array.from({ length: 30 }, (_, index) => {
          const k = index + 1;
          return takeLayers(limit, L(k % 2 === 1 ? VM : VR), ipn(k));
        }),
      );
      expect(spread.filter((result) => result.allowed)).toHaveLength(20);
      expect(
        spread.filter((result) => !result.allowed && result.refusedBy === 'account'),
      ).toHaveLength(10);
      expect(await count(keys(VM, IPA).account)).toBe('15');
      expect(await count(keys(VR, IPA).account)).toBe('15');
      expect(await count(keys(H, IPA).account)).toBe('20');
    }
  });

  it('TC-R1-72-05 a trust passes the account lock of both layers, not the pair delay', async () => {
    const limit = store();
    for (let n = 1; n <= 20; n += 1) await takeLayers(limit, L(VM), ipn(n));
    at(1);
    // (a)
    expect(await takeLayers(limit, L(VR), IPA)).toMatchObject({
      allowed: false,
      refusedBy: 'account',
    });
    // (b)
    expect(await takeLayers(limit, L(VR), IPA, { trusted: true })).toMatchObject({
      allowed: true,
      passedAccountLock: true,
    });
    // (c)
    expect(await takeLayers(limit, L(VM), IPB, { trusted: true })).toMatchObject({
      allowed: true,
      passedAccountLock: true,
    });
    // (d) The trusted take (c) at T0+1 counted and set a new lock of VM (R1-70: a trusted take can
    // set a new lock), so the lock ends at T0+61.
    expect(await takeLayers(limit, L(VM), IPC)).toEqual({
      allowed: false,
      refusedBy: 'login',
      retryAfterSeconds: 60,
    });
    at(2);
    for (let i = 0; i < 5; i += 1) {
      expect((await takeLayers(limit, L(VM), ipn(41), { trusted: true })).allowed).toBe(true);
    }
    at(3);
    // (e)
    expect(await takeLayers(limit, L(VR), ipn(41), { trusted: true })).toMatchObject({
      allowed: false,
      refusedBy: 'account',
    });
    // (f)
    expect(await takeLayers(limit, L(VM), ipn(41), { trusted: true })).toEqual({
      allowed: false,
      refusedBy: 'login',
      retryAfterSeconds: 59,
    });
    // No lock: no key passedAccountLock.
    expect(
      await takeLayers(limit, { visible: 'login:9876500007', hidden: 'account:u7' }, IPA, {
        trusted: true,
      }),
    ).toStrictEqual({ allowed: true, locks: [] });
  });

  it('TC-R1-72-06 Redis holds only keyed hashes of the subjects of both layers', async () => {
    const limit = store();
    const all = [
      subjectsOf('9876500001', 'u1'),
      subjectsOf('WBPRB26R0000001', 'u1'),
      subjectsOf('9876500003'),
      subjectsOf('WBPRB26R0000009'),
    ];
    for (const subjects of all) {
      for (const ip of ['203.0.113.7', '2001:db8:1:2::1']) {
        for (let i = 0; i < 5; i += 1) await takeLayers(limit, subjects, ip);
      }
    }
    const dump = await dumpRedis(redis);
    for (const text of [
      '9876500001',
      'WBPRB26R0000001',
      '9876500003',
      'WBPRB26R0000009',
      'u1',
      'account:',
      'decoy',
      '203.0.113.7',
      '2001:db8',
    ]) {
      expect(dump).not.toContain(text);
    }
    expect(dump).not.toMatch(/login:(?!lim:)/);
    const names = await redis.keys('*');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(KEY_NAME);

    const other = store(testPassword('login-limit-kh2'));
    await other.take('account:u1', IPA);
    await other.take(decoySubject(parseLogin('9876500003')), IPA);
    const added = (await redis.keys('*')).filter((name) => !names.includes(name));
    expect(added).toHaveLength(4);
    expect(loginLimitKeys({ hmacKey, prefix: PREFIX }, 'decoy:9876500003', IPA).account).not.toBe(
      loginLimitKeys({ hmacKey, prefix: PREFIX }, 'login:9876500003', IPA).account,
    );
  });
});
