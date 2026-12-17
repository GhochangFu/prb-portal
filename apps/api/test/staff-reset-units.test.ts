// The units of the staff password reset (R1-45): the reset subject of an e-mail, the 2 limit sets
// of the reset in the R1-46 store (the request set and the verify set) and the staff recipient
// directory. Real Redis and real PostgreSQL (the staff world); the clock of the limit sets is the
// clock of the test.
import { createAccountRecipientDirectory } from '@prb/accounts';
import {
  STAFF_LOGIN_LIMIT_PREFIX,
  STAFF_RESET_REQUEST_PREFIX,
  STAFF_RESET_VERIFY_PREFIX,
} from '@prb/staff';
import type { EnqueueInput } from '@prb/notify';
import { testPassword } from '@prb/testing';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import {
  createLoginLimit,
  type LimitTake,
  type LoginLimit,
  type LoginLimitDeps,
} from '../src/common/login-limit/login-limit.store.js';
import { resetEmail, resetSubject } from '../src/staff/password-reset/reset-subject.js';
import { createStaffRecipientDirectory } from '../src/staff/password-reset/staff-directory.js';
import { T0, useStaffWorld } from './staff-world.js';

const SUBJECT_KEY = 'fake-reset-subject-key-000000000000';
const IPA = '203.0.113.7';
const IPB = '203.0.113.8';
const NO_LOCK: LimitTake = { allowed: true, locks: [] };
const CENTRAL = 'prb_central';

const world = useStaffWorld();

let nowMs = T0;
const now = (): Date => new Date(nowMs);
// The clock of the limit sets: T0 + seconds.
function at(seconds: number): void {
  nowMs = T0 + Math.round(seconds * 1000);
}

function ipn(n: number): string {
  return `198.51.100.${String(n)}`;
}

function subjectOf(text: string): string {
  const email = resetEmail(text);
  if (email === undefined) throw new Error('not an e-mail');
  return resetSubject(SUBJECT_KEY, email);
}

// A limit set with the defaults of R1-46 (5, 60, 900, 20, 60, 900).
function limitSet(redis: Redis, prefix: LoginLimitDeps['prefix'], hmacKey: string): LoginLimit {
  return createLoginLimit({
    redis,
    hmacKey,
    prefix,
    maxFailures: 5,
    delayBaseSeconds: 60,
    lockSeconds: 900,
    accountMaxFailures: 20,
    accountLockSeconds: 60,
    windowSeconds: 900,
    now,
  });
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

// The keys of a prefix with their values (no TTL: the TTL of Redis uses the real clock).
async function snapshot(redis: Redis, prefix: string): Promise<string> {
  const keys = (await redis.keys(`${prefix}*`)).sort();
  const lines: string[] = [];
  for (const key of keys) {
    const type = await redis.type(key);
    const value = type === 'hash' ? await redis.hgetall(key) : await redis.get(key);
    lines.push(`${key} ${JSON.stringify(value)}`);
  }
  return lines.join('\n');
}

describe('reset subject', () => {
  it('TC-R1-45-03 resetSubject gives 1 subject for the spellings of 1 e-mail', () => {
    const spellings = [
      'pa1@prb.example.test',
      'PA1@PRB.Example.Test',
      '  pa1@prb.example.test  ',
      'pa1@prb.example.test\t',
    ];
    const subjects = spellings.map(subjectOf);
    expect(new Set(subjects).size).toBe(1);
    const first = subjects[0] ?? '';
    const pa2 = subjectOf('pa2@prb.example.test');
    const tes = subjectOf('pa1@prb.example.tes');
    expect(new Set([first, pa2, tes]).size).toBe(3);
    for (const subject of [first, pa2, tes]) {
      expect(subject).toMatch(/^reset:[0-9a-f]{64}$/);
      expect(subject).not.toContain('pa1');
      expect(subject).not.toContain('@');
    }
    // Another key gives another subject.
    expect(resetSubject('fake-reset-subject-key-111111111111', 'pa1@prb.example.test')).not.toBe(
      first,
    );

    expect(resetEmail("pa1@prb.example.test'; drop table staff_account;--")).toBeUndefined();
    expect(resetEmail('')).toBeUndefined();
    expect(resetEmail('pa1')).toBeUndefined();
    const long = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(62)}`;
    expect(long).toHaveLength(255);
    expect(resetEmail(long)).toBeUndefined();
    expect(resetEmail('PA1@PRB.EXAMPLE.TEST')).toBe('pa1@prb.example.test');
  });
});

describe('reset limit sets', () => {
  it('TC-R1-45-02 (a) the request set: the 5th take from 1 IP address sets a delay of 60 s', async () => {
    const w = world();
    at(0);
    const requests = limitSet(w.redis, STAFF_RESET_REQUEST_PREFIX, testPassword('fake-limit'));
    const s = subjectOf('pa1@prb.example.test');
    for (const second of [0, 1, 2, 3]) {
      at(second);
      expect(await requests.take(s, IPA)).toEqual(NO_LOCK);
    }
    at(4);
    expect(await requests.take(s, IPA)).toEqual(pairLock(60));
    at(5);
    expect(await requests.take(s, IPA)).toEqual(refused(59));
    expect(await requests.take(s, IPB)).toEqual(NO_LOCK);
  });

  it('TC-R1-45-02 (b) the request set: the 20th take from 20 IP addresses locks the subject for 60 s', async () => {
    const w = world();
    at(0);
    const requests = limitSet(w.redis, STAFF_RESET_REQUEST_PREFIX, testPassword('fake-limit'));
    const s2 = subjectOf('pa2@prb.example.test');
    for (let n = 1; n <= 19; n += 1) expect(await requests.take(s2, ipn(n))).toEqual(NO_LOCK);
    expect(await requests.take(s2, ipn(20))).toEqual(accountLock(60));
    at(1);
    expect(await requests.take(s2, ipn(21))).toEqual(refused(59));
  });

  it('TC-R1-45-02 (c) the verify set: succeed clears the count of the IP address', async () => {
    const w = world();
    at(0);
    const verifies = limitSet(w.redis, STAFF_RESET_VERIFY_PREFIX, testPassword('fake-limit'));
    const s = subjectOf('pa1@prb.example.test');
    for (let i = 0; i < 4; i += 1) expect(await verifies.take(s, IPA)).toEqual(NO_LOCK);
    expect(await verifies.take(s, IPA)).toEqual(pairLock(60));
    await verifies.succeed(s, IPA);
    for (let i = 0; i < 4; i += 1) expect(await verifies.take(s, IPA)).toEqual(NO_LOCK);
    expect(await verifies.take(s, IPA)).toEqual(pairLock(60));
  });

  it('TC-R1-45-02 (d) the key names of the 2 sets, and the login set does not change', async () => {
    const w = world();
    at(0);
    const hmacKey = testPassword('fake-limit');
    const login = limitSet(w.redis, STAFF_LOGIN_LIMIT_PREFIX, hmacKey);
    for (let i = 0; i < 5; i += 1) await login.take('account:6c1f0b8e', IPA);
    for (let n = 1; n <= 3; n += 1) await login.take('account:6c1f0b8e', ipn(n));
    const loginBefore = await snapshot(w.redis, STAFF_LOGIN_LIMIT_PREFIX);
    expect(loginBefore).not.toBe('');

    const requests = limitSet(w.redis, STAFF_RESET_REQUEST_PREFIX, hmacKey);
    const verifies = limitSet(w.redis, STAFF_RESET_VERIFY_PREFIX, hmacKey);
    const s = subjectOf('pa1@prb.example.test');
    const s2 = subjectOf('pa2@prb.example.test');
    for (let i = 0; i < 5; i += 1) {
      await requests.take(s, IPA);
      await verifies.take(s, IPA);
    }
    for (let n = 1; n <= 20; n += 1) {
      await requests.take(s2, ipn(n));
      await verifies.take(s2, ipn(n));
    }
    await verifies.succeed(s, IPA);
    expect(await requests.claimUnlock(s)).toBeDefined();
    expect(await verifies.claimUnlock(s)).toBeDefined();
    expect(await requests.markLock(s, 'account_ip')).toBeDefined();
    expect(await verifies.markLock(s2, 'account')).toBeDefined();

    const requestKeys = await w.redis.keys(`${STAFF_RESET_REQUEST_PREFIX}*`);
    const verifyKeys = await w.redis.keys(`${STAFF_RESET_VERIFY_PREFIX}*`);
    expect(requestKeys.length).toBeGreaterThan(0);
    expect(verifyKeys.length).toBeGreaterThan(0);
    for (const key of requestKeys) expect(key).toMatch(/^staff:reset:req:[apmu]:[0-9a-f]{64}$/);
    for (const key of verifyKeys) expect(key).toMatch(/^staff:reset:ver:[apmu]:[0-9a-f]{64}$/);
    for (const kind of ['a', 'p', 'm', 'u']) {
      const name = `${STAFF_RESET_REQUEST_PREFIX}${kind}:`;
      expect(requestKeys.some((key) => key.startsWith(name))).toBe(true);
    }
    expect(await snapshot(w.redis, STAFF_LOGIN_LIMIT_PREFIX)).toBe(loginBefore);

    const dump = await w.dump();
    // No e-mail, no IP address and no reset subject in clear (the key prefix has the word reset).
    const subjects = [s, s2, s.slice('reset:'.length), s2.slice('reset:'.length)];
    for (const text of ['@', 'pa1', 'pa2', 'prb.example', '203.0.113', '198.51.100', ...subjects]) {
      expect(dump.includes(text)).toBe(false);
    }
  });
});

describe('staff recipient directory', () => {
  it('TC-R1-45-48 the staff recipient directory', async () => {
    const w = world();
    await w.seed('PA1');
    await w.seed('VO1');
    await w.seed('PU3');
    await w.seedAccount({
      email: 'pd1@prb.example.test',
      name: 'PARTHA DEY',
      role: 'prb_admin',
      enrolled: true,
      status: 'disabled',
    });
    const directory = createStaffRecipientDirectory(w.pg.appDb(CENTRAL, 1));
    const ask = (recipient: string): Promise<boolean> =>
      directory.hasAccount({ channel: 'email', recipient });

    expect(await ask('pa1@prb.example.test')).toBe(true);
    expect(await ask(resetEmail('PA1@PRB.EXAMPLE.TEST') ?? '')).toBe(true);
    expect(await ask('pd1@prb.example.test')).toBe(false);
    expect(await ask('vo1@prb.example.test')).toBe(false);
    expect(await ask('pu3@prb.example.test')).toBe(false);
    expect(await ask('nobody@prb.example.test')).toBe(false);
    expect(await directory.hasAccount({ channel: 'sms', recipient: '9876500001' })).toBe(false);

    // The directory of apps/otp never answers true for a staff e-mail (planner decision P4).
    const otpDirectory = createAccountRecipientDirectory({ url: w.pg.otpDirUrl, poolMax: 1 });
    try {
      expect(
        await otpDirectory.hasAccount({ channel: 'email', recipient: 'pa1@prb.example.test' }),
      ).toBe(false);
    } finally {
      await otpDirectory.close();
    }
  });
});

describe('staff runtime', () => {
  it('TC-R1-45-02 (runtime) the staff runtime has the 2 reset limits and the OTP service', async () => {
    const w = world();
    await w.seed('PA1');
    const jobs: EnqueueInput[] = [];
    const m = await w.m({
      notifier: (inner) => ({
        enqueue(input) {
          jobs.push(input);
          return inner.enqueue(input);
        },
      }),
    });
    const runtime = m.runtime();
    expect(await runtime.resetRequestLimit.take('reset:x', IPA)).toEqual(NO_LOCK);
    expect(await runtime.resetVerifyLimit.take('reset:x', IPA)).toEqual(NO_LOCK);
    const requestKeys = await w.keys(`${STAFF_RESET_REQUEST_PREFIX}*`);
    const verifyKeys = await w.keys(`${STAFF_RESET_VERIFY_PREFIX}*`);
    expect(requestKeys.length).toBeGreaterThan(0);
    expect(verifyKeys.length).toBeGreaterThan(0);
    expect(await w.keys(`${STAFF_LOGIN_LIMIT_PREFIX}*`)).toEqual([]);

    const result = await runtime.otp.requestOtp({
      purpose: 'staff_password_reset',
      channel: 'email',
      recipient: 'pa1@prb.example.test',
      ip: IPA,
    });
    expect(result).toEqual({ status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      templateCode: 'otp_staff_password_reset_email',
      channel: 'email',
      recipient: 'pa1@prb.example.test',
    });
    expect(jobs[0]?.variables.code).toMatch(/^[0-9]{6}$/);
    // The job is in the queue `notification` of the Redis of the queue (here the own Redis).
    expect((await w.keys('bull:notification:*')).length).toBeGreaterThan(0);

    // The close of the app closes the queue Redis and the Redis of the state.
    // The disconnect ends each client after its socket closes.
    await m.app.close();
    await vi.waitFor(() => {
      expect(runtime.queueRedis.status).toBe('end');
      expect(runtime.redis.status).toBe('end');
    });
  });
});
