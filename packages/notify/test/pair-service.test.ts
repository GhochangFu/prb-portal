// The paired code service on Redis (R1-105, lead decision L6): 2 codes for 1 contact change
// request, the limits of a request and of an account, 1 use, and the decoy with the same work.
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PAIR_ACCOUNT_CODES_LIMIT,
  PAIR_ACCOUNT_COMPLETE_LIMIT,
  PAIR_ACCOUNT_WINDOW_SECONDS,
  PAIR_COOLDOWN_SECONDS,
  PAIR_MAX_TRIES,
  PAIR_REQUEST_SETS_LIMIT,
  PAIR_REQUEST_TRIES_LIMIT,
  createNotifier,
  createPairedCodeService,
  otpHash,
  pairAccountKey,
} from '../src/index.js';
import type { EnqueueInput, PairTarget, PairedCodeService, Purpose } from '../src/index.js';
import { IPA, T0, useOtpWorld } from './support/otp-world.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    createHmac: vi.fn(real.createHmac),
    randomBytes: vi.fn(real.randomBytes),
    randomInt: vi.fn(real.randomInt),
    timingSafeEqual: vi.fn(real.timingSafeEqual),
  };
});

const world = useOtpWorld();

const HOUR = PAIR_ACCOUNT_WINDOW_SECONDS;
const R1: PairTarget = {
  requestId: '0b7c1f5e-3a52-4c86-9d1e-6f2a8b9c0d11',
  mobile: '9876500111',
  email: 'new1@example.test',
};
const R2: PairTarget = { ...R1, requestId: '5d2e9a40-7b16-4f03-8c55-1e3d7a6b4c22' };

interface Codes {
  mobileCode: string;
  emailCode: string;
}

let pairs: PairedCodeService;

function hmacKey(): string {
  return world().config.otpHmacKey;
}

function account(no = 'WBPRB26R0000001'): string {
  return pairAccountKey(hmacKey(), no, '2003-08-14');
}

function issue(target: PairTarget | null = R1, key = target?.requestId ?? 'decoy:a') {
  return pairs.issue({ key, accountKey: account(), target });
}

function take(codes: Codes, target: PairTarget | null = R1, key = target?.requestId ?? 'decoy:a') {
  return pairs.take({ key, accountKey: account(), target, ...codes });
}

function codesOf(jobs: EnqueueInput[]): Codes {
  const code = (channel: string) =>
    jobs.find((job) => job.channel === channel)?.variables.code ?? 'no code';
  return { mobileCode: code('sms'), emailCode: code('email') };
}

// The codes of an accepted issue.
async function newCodes(target: PairTarget = R1): Promise<Codes> {
  const { jobs } = await issue(target);
  expect(jobs).toHaveLength(2);
  return codesOf(jobs);
}

// Another code with 6 digits.
function other(code: string): string {
  return String((Number(code) + 1) % 1_000_000).padStart(6, '0');
}

function wrong(codes: Codes): Codes {
  return { mobileCode: other(codes.mobileCode), emailCode: other(codes.emailCode) };
}

// The commands that Redis runs for the call, also in the scripts: the source (lua or a client),
// the name and the count of the arguments.
async function commandsOf(run: () => Promise<unknown>): Promise<string[]> {
  const { redis } = world();
  const monitor = await redis.monitor();
  try {
    const seen: string[] = [];
    const ended = new Promise<void>((resolve) => {
      monitor.on('monitor', (_time: string, args: string[], source: string) => {
        if (args[1] === 'end-of-run') resolve();
        else seen.push(`${source === 'lua' ? 'lua' : 'client'} ${args[0] ?? ''} ${args.length}`);
      });
    });
    await run();
    await redis.echo('end-of-run');
    await ended;
    return seen;
  } finally {
    monitor.disconnect();
  }
}

// The count of the calls of node:crypto for the call.
async function cryptoWorkOf(run: () => Promise<unknown>): Promise<number[]> {
  const mocks = [createHmac, randomBytes, randomInt, timingSafeEqual].map((f) => vi.mocked(f));
  for (const mock of mocks) mock.mockClear();
  await run();
  return mocks.map((mock) => mock.mock.calls.length);
}

beforeEach(() => {
  const w = world();
  pairs = createPairedCodeService({ redis: w.redis, config: w.config, now: () => w.now() });
});

describe('the paired code service on Redis', () => {
  it('R1-105 pair: the limits are the limits of the plan', () => {
    expect([PAIR_MAX_TRIES, PAIR_COOLDOWN_SECONDS, HOUR]).toEqual([5, 60, 3600]);
    expect([PAIR_ACCOUNT_CODES_LIMIT, PAIR_ACCOUNT_COMPLETE_LIMIT]).toEqual([5, 10]);
    expect([PAIR_REQUEST_SETS_LIMIT, PAIR_REQUEST_TRIES_LIMIT]).toEqual([10, 20]);
  });

  it('R1-105 pair: an issue gives 2 jobs with 2 codes and calls no notifier', async () => {
    const w = world();
    const { jobs, expiresAt } = await issue();
    expect(expiresAt).toEqual(new Date(T0 + 600_000));
    const { mobileCode, emailCode } = codesOf(jobs);
    expect(mobileCode).toMatch(/^[0-9]{6}$/);
    expect(emailCode).toMatch(/^[0-9]{6}$/);
    expect(vi.mocked(randomInt).mock.calls.length).toBeGreaterThanOrEqual(2);
    const common = { purpose: 'contact_request', expiresAt };
    expect(jobs).toEqual([
      {
        templateCode: 'otp_contact_request_sms',
        channel: 'sms',
        recipient: R1.mobile,
        variables: { code: mobileCode },
        ...common,
      },
      {
        templateCode: 'otp_contact_request_email',
        channel: 'email',
        recipient: R1.email,
        variables: { code: emailCode },
        ...common,
      },
    ]);
    expect(await w.queue.getJobs()).toEqual([]);
    // The notifier accepts the 2 jobs.
    const { notifyJobKey: jobKey, attempts, backoffMs } = w.config;
    const notifier = createNotifier({ queue: w.queue, jobKey, attempts, backoffMs });
    for (const job of jobs) await notifier.enqueue(job);
    expect(await w.payloads()).toHaveLength(2);
  });

  it('R1-105 pair: the key names and the state', async () => {
    const w = world();
    const codes = await newCodes();
    expect(await take(wrong(codes))).toBe(false);
    const hash = createHmac('sha256', hmacKey());
    const acct = hash.update('cr-account:WBPRB26R0000001:2003-08-14').digest('hex');
    expect(account()).toBe(acct);
    const window = String(T0 / 1000 / HOUR);
    const keys = await w.keys('cr:*');
    expect(keys.map((key) => key.replace(/[0-9a-f]{64}/, '<h>'))).toEqual([
      `cr:acct:codes:<h>:${window}`,
      `cr:acct:complete:<h>:${window}`,
      'cr:cool:<h>',
      'cr:pair:<h>',
      'cr:sets:<h>',
      'cr:tries:<h>',
    ]);
    expect(keys[0]).toContain(acct);
    expect(keys[1]).toContain(acct);
    const state = await w.redis.hgetall(keys[3] ?? '');
    expect(Object.keys(state).sort()).toEqual(['emailHash', 'expiresAt', 'mobileHash', 'tries']);
    expect(state.tries).toBe('1');
    // Each key has an end. The counters of a request live longer than a request (72 hours).
    for (const key of keys) expect(await w.redis.ttl(key), key).toBeGreaterThan(0);
    for (const key of keys.slice(4)) {
      expect(await w.redis.ttl(key), key).toBeGreaterThan(259_200);
      expect(await w.redis.ttl(key), key).toBeLessThanOrEqual(259_260);
    }
  });

  it('R1-105 pair: Redis holds no code, recipient, request ID or key', async () => {
    const w = world();
    const codes = await newCodes();
    await take(wrong(codes));
    const dump = await w.dump();
    // A code can be a part of a hash or of a time by chance: search it as a whole word.
    for (const code of Object.values(codes)) expect(dump).not.toMatch(new RegExp(`\\b${code}\\b`));
    for (const secret of [R1.mobile, R1.email, R1.requestId, 'WBPRB26R0000001', '2003-08-14']) {
      expect(dump).not.toContain(secret);
    }
    expect(dump).not.toContain(hmacKey());
  });

  it('R1-105 pair: the cooldown is 60 s and a new set replaces the old set', async () => {
    const w = world();
    const first = await newCodes();
    w.at(59);
    const refused = await issue();
    expect(refused).toEqual({ jobs: [], expiresAt: new Date(T0 + 659_000) });
    w.at(60);
    const second = await newCodes();
    if (first.mobileCode !== second.mobileCode || first.emailCode !== second.emailCode) {
      expect(await take(first)).toBe(false);
    }
    expect(await take(second)).toBe(true);
  });

  it('R1-105 pair: a refused issue keeps the live set', async () => {
    const codes = await newCodes();
    world().at(59);
    expect((await issue()).jobs).toEqual([]);
    expect(await take(codes)).toBe(true);
  });

  it('R1-105 pair: a set lives 600 s on the service clock', async () => {
    const w = world();
    const first = await newCodes();
    w.at(599.999);
    expect(await take(first)).toBe(true);
    w.at(1000);
    const second = await newCodes();
    w.at(1600);
    expect(await take(second)).toBe(false);
  });

  it('R1-105 pair: a set has 5 tries', async () => {
    const w = world();
    const first = await newCodes();
    for (let i = 0; i < 4; i += 1) expect(await take(wrong(first))).toBe(false);
    expect(await take(first)).toBe(true);
    // The next hour: the limit of the account is not the reason of the refusal.
    w.at(HOUR);
    const second = await newCodes();
    for (let i = 0; i < 5; i += 1) expect(await take(wrong(second))).toBe(false);
    expect(await take(second)).toBe(false);
  });

  it('R1-105 pair: 1 right code is not enough, and each code has its channel', async () => {
    const w = world();
    vi.mocked(randomInt)
      .mockReturnValueOnce(111111 as never)
      .mockReturnValueOnce(222222 as never);
    const codes = await newCodes();
    expect(new Set(Object.values(codes)).size).toBe(2);
    expect(await take({ ...codes, emailCode: other(codes.emailCode) })).toBe(false);
    expect(await take({ ...codes, mobileCode: other(codes.mobileCode) })).toBe(false);
    expect(await take({ mobileCode: codes.emailCode, emailCode: codes.mobileCode })).toBe(false);
    // The codes belong to the recipients of the issue.
    expect(await take(codes, { ...R1, mobile: '9876500112' })).toBe(false);
    expect(await take(codes)).toBe(true);
    expect(await w.keys('cr:pair:*')).toEqual([]);
  });

  it('R1-105 pair: a pair is valid 1 time, also for 2 takes at the same time', async () => {
    const w = world();
    const first = await newCodes();
    expect(await take(first)).toBe(true);
    expect(await take(first)).toBe(false);
    for (let run = 1; run <= 5; run += 1) {
      w.at(run * HOUR);
      const codes = await newCodes();
      const results = await Promise.all([take(codes), take(codes)]);
      expect(results.sort(), String(run)).toEqual([false, true]);
    }
  });

  it('R1-105 pair: a decoy gives no job and never gives true', async () => {
    const w = world();
    const { jobs, expiresAt } = await issue(null);
    expect(jobs).toEqual([]);
    expect(expiresAt).toEqual(new Date(T0 + 600_000));
    const [key = ''] = await w.keys('cr:pair:*');
    const state = await w.redis.hgetall(key);
    expect(state.mobileHash).toMatch(/^[0-9a-f]{64}$/);
    expect(state.emailHash).toMatch(/^[0-9a-f]{64}$/);
    // The 2 hashes are random values, not hashes of codes.
    const random = vi
      .mocked(randomBytes)
      .mock.results.map((result) => (result.value as unknown as Buffer).toString('hex'));
    expect(random).toEqual(expect.arrayContaining([state.mobileHash, state.emailHash]));
    expect(await take({ mobileCode: '000000', emailCode: '000000' }, null)).toBe(false);
    // Also with the key and the right codes of a live set: a target that is null is never true.
    const codes = await newCodes();
    expect(await take(codes, null, R1.requestId)).toBe(false);
    expect(await take(codes)).toBe(true);
  });

  it('R1-105 pair: a decoy does the same work as a real target', async () => {
    const w = world();
    const zero = { mobileCode: '000000', emailCode: '000000' };
    const steps = (target: PairTarget | null, no: string) => {
      const base = { key: target?.requestId ?? 'decoy:b', accountKey: account(no), target };
      return {
        issue: () => pairs.issue(base),
        take: () => pairs.take({ ...base, ...zero }),
      };
    };
    // The scripts are in the cache of Redis before the compare.
    await steps(R2, 'warm').take();
    await steps(R2, 'warm').issue();
    const real = steps(R1, 'real');
    const decoy = steps(null, 'decoy');
    // A take with no set, an issue, an issue in the cooldown, and a wrong pair with a live set.
    const order = ['take', 'issue', 'issue', 'take'] as const;
    for (const step of order) {
      const expected = await commandsOf(real[step]);
      expect(expected.length, step).toBeGreaterThan(1);
      expect(await commandsOf(decoy[step]), step).toEqual(expected);
    }
    w.at(HOUR);
    for (const step of order) {
      const expected = await cryptoWorkOf(real[step]);
      expect(await cryptoWorkOf(decoy[step]), step).toEqual(expected);
      // Each take compares the 2 hashes, also with no set.
      if (step === 'take') expect(expected[3]).toBe(2);
    }
  });

  it.each([
    ['a real target', R1],
    ['a decoy', null],
  ])('R1-105 pair: an account has 5 issues in 3600 s (%s)', async (_name, target) => {
    const w = world();
    for (let i = 0; i < 5; i += 1) {
      w.at(i * 60);
      await issue(target);
    }
    // Another request of the same account has the same limit.
    w.at(300);
    expect((await issue(R1)).jobs).toEqual([]);
    expect((await issue(R2)).jobs).toEqual([]);
    const accountKey = account('WBPRB26R0000002');
    const free = await pairs.issue({ key: R2.requestId, accountKey, target: R2 });
    expect(free.jobs).toHaveLength(2);
    w.at(HOUR);
    expect((await issue(R1)).jobs).toHaveLength(2);
  });

  it.each([
    ['a real target', R1],
    ['a decoy', null],
  ])('R1-105 pair: an account has 10 takes in 3600 s (%s)', async (_name, target) => {
    const w = world();
    for (let i = 0; i < 10; i += 1) {
      await take({ mobileCode: '000000', emailCode: '000000' }, target);
    }
    const codes = await newCodes(R2);
    expect(await take(codes, R2)).toBe(false);
    w.at(HOUR);
    expect(await take(await newCodes(R2), R2)).toBe(true);
  });

  it('R1-105 pair: a request has 10 sets', async () => {
    const w = world();
    for (let i = 0; i < 10; i += 1) {
      w.at(i * HOUR);
      expect((await issue()).jobs, String(i)).toHaveLength(2);
    }
    w.at(10 * HOUR);
    expect((await issue()).jobs).toEqual([]);
    expect((await issue(R2)).jobs).toHaveLength(2);
  });

  it('R1-105 pair: a request has 20 takes', async () => {
    const w = world();
    for (let i = 0; i < 20; i += 1) {
      w.at(Math.floor(i / 5) * HOUR);
      expect(await take({ mobileCode: '000000', emailCode: '000000' })).toBe(false);
    }
    w.at(5 * HOUR);
    expect(await take(await newCodes())).toBe(false);
    expect(await take(await newCodes(R2), R2)).toBe(true);
  });

  it('R1-105 pair: a code of another request or purpose is not valid', async () => {
    const w = world();
    vi.mocked(randomInt)
      .mockReturnValueOnce(333333 as never)
      .mockReturnValueOnce(444444 as never)
      .mockReturnValueOnce(555555 as never)
      .mockReturnValueOnce(666666 as never);
    await newCodes(R1);
    const codes2 = await newCodes(R2);
    expect(await take(codes2, R1)).toBe(false);
    // Also when the state of R2 is under the key of R1: the hash holds the request ID.
    expect(
      await pairs.take({ key: R2.requestId, accountKey: account(), target: R1, ...codes2 }),
    ).toBe(false);
    // The codes of the OTP service for the same recipients: also when the 2 states are copied.
    const [state = ''] = (await w.keys('cr:pair:*')).slice(0, 1);
    for (const purpose of ['contact_change', 'password_reset'] satisfies Purpose[]) {
      const code = '777777';
      const hash = (channel: 'sms' | 'email', recipient: string) =>
        otpHash(hmacKey(), { purpose, channel, recipient, code }).toString('hex');
      const fields = { mobileHash: hash('sms', R1.mobile), emailHash: hash('email', R1.email) };
      for (const key of await w.keys('cr:pair:*')) await w.redis.hset(key, fields);
      expect(await w.redis.hget(state, 'mobileHash')).toBe(fields.mobileHash);
      const codes = { mobileCode: code, emailCode: code };
      expect(await take(codes, R1), purpose).toBe(false);
      expect(await take(codes, R2), purpose).toBe(false);
    }
    // And a pair code is not right for the OTP service.
    w.at(120);
    vi.mocked(randomInt).mockReturnValueOnce(888888 as never);
    const target = { purpose: 'contact_change', channel: 'sms', recipient: R1.mobile } as const;
    await w.service.requestOtp({ ...target, ip: IPA });
    const { mobileCode } = await newCodes(R1);
    if (mobileCode !== '888888') {
      const result = await w.service.verifyOtp({ ...target, code: mobileCode, ip: IPA });
      expect(result).toEqual({ verified: false });
    }
  });

  it('R1-105 pair: clear removes the set and its cooldown, not the counters', async () => {
    const w = world();
    const first = await newCodes();
    await pairs.clear(R1.requestId);
    expect(await w.keys('cr:pair:*')).toEqual([]);
    expect(await w.keys('cr:cool:*')).toEqual([]);
    expect(await w.keys('cr:sets:*')).toHaveLength(1);
    expect(await w.keys('cr:acct:codes:*')).toHaveLength(1);
    expect(await take(first)).toBe(false);
    expect(await take(await newCodes())).toBe(true);
  });
});
