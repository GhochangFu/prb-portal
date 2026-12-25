// The OTP service on Redis (design 5.2, 16): the atomic request script, the tries, the expiry, the
// one-time tokens and the decoy for an unknown recipient of a password reset.
import { randomInt, timingSafeEqual } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotifyError,
  createEmptyRecipientDirectory,
  otpRecipientCounterKey,
  otpRecipientDayCounterKey,
  otpStateKey,
  recipientHash,
  windowNumber,
} from '../src/index.js';
import type {
  OtpRequestResult,
  OtpTarget,
  OtpVerifyResult,
  Purpose,
  RecipientDirectory,
} from '../src/index.js';
import { IPA, IPB, T0, ipCounterKey, useOtpWorld } from './support/otp-world.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    randomInt: vi.fn(real.randomInt),
    timingSafeEqual: vi.fn(real.timingSafeEqual),
  };
});

const world = useOtpWorld();

const ACCEPTED = { status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 };
const NOT_VERIFIED = { verified: false };
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

type Target = OtpTarget & { ip: string };

function target(change: Partial<Target> = {}): Target {
  return {
    purpose: 'registration',
    channel: 'sms',
    recipient: '9876500001',
    ip: IPA,
    ...change,
  };
}

// The next code of generateOtpCode.
function nextCode(code: number): void {
  vi.mocked(randomInt).mockReturnValueOnce(code as never);
}

function request(change: Partial<Target> = {}): Promise<OtpRequestResult> {
  return world().service.requestOtp(target(change));
}

function verify(code: string, change: Partial<Target> = {}): Promise<OtpVerifyResult> {
  return world().service.verifyOtp({ ...target(change), code });
}

// The token of a verify that must be right.
async function token(code: string, change: Partial<Target> = {}): Promise<string> {
  const result = await verify(code, change);
  if (!('verified' in result) || !result.verified) throw new Error('the verify is not right');
  return result.verificationToken;
}

function hashOf(channel: 'sms' | 'email', recipient: string): string {
  return recipientHash(world().env.OTP_HMAC_KEY, channel, recipient);
}

function stateKey(purpose: Purpose, channel: 'sms' | 'email', recipient: string): string {
  return otpStateKey(purpose, hashOf(channel, recipient));
}

function state(
  recipient = '9876500001',
  purpose: Purpose = 'registration',
  channel: 'sms' | 'email' = 'sms',
): Promise<Record<string, string>> {
  return world().redis.hgetall(stateKey(purpose, channel, recipient));
}

function recipientCounter(recipient: string, seconds = 0): Promise<string | null> {
  const window = windowNumber(new Date(T0 + seconds * 1000), 3600);
  return world().redis.get(
    otpRecipientCounterKey('registration', hashOf('sms', recipient), window),
  );
}

function ipCounter(kind: 'req' | 'verify', ip: string, seconds = 0): Promise<string | null> {
  const window = windowNumber(new Date(T0 + seconds * 1000), 600);
  return world().redis.get(ipCounterKey(world().env.OTP_HMAC_KEY, kind, ip, window));
}

// The 10-digit numbers from first to first + count - 1.
function numbers(first: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) => String(first + index));
}

// A right verify: exactly the keys verified (true) and verificationToken (43 characters).
function expectVerified(result: OtpVerifyResult): void {
  expect(Object.keys(result)).toEqual(['verified', 'verificationToken']);
  const token = 'verificationToken' in result ? result.verificationToken : '';
  expect(TOKEN.test(token)).toBe(true);
  expect('verified' in result && result.verified).toBe(true);
}

beforeEach(() => {
  vi.mocked(randomInt).mockClear();
  vi.mocked(timingSafeEqual).mockClear();
});

describe('the OTP service on Redis', () => {
  it('TC-R1-05-10 (service) Redis holds no code, recipient or key after a request', async () => {
    const w = world();
    nextCode(482913);
    expect(await request({ recipient: '+91 98765 00001' })).toEqual(ACCEPTED);
    const secrets = ['482913', '9876500001', '919876500001', w.env.OTP_HMAC_KEY, '203.0.113.7'];
    secrets.push(w.env.NOTIFY_JOB_KEY);

    const first = await w.dump();
    for (const secret of secrets) expect(first.includes(secret)).toBe(false);
    expect(Object.keys(await state()).sort()).toEqual(['expiresAt', 'hash', 'tries']);
    const jobs = await w.queue.getJobs();
    expect(jobs).toHaveLength(1);
    expect(Object.keys(jobs[0]?.data as object)).toEqual(['v', 'enc']);

    const verificationToken = await token('482913');
    const last = await w.dump();
    for (const secret of [...secrets, verificationToken]) expect(last.includes(secret)).toBe(false);
    expect(await w.keys('otp:state:*')).toEqual([]);
  });

  it('TC-R1-05-16 a new code replaces the old code', async () => {
    nextCode(482913);
    nextCode(105267);
    expect(await request()).toEqual(ACCEPTED);
    world().at(60);
    expect(await request()).toEqual(ACCEPTED);

    expect(await verify('482913')).toEqual(NOT_VERIFIED);
    expect((await state()).tries).toBe('1');
    expectVerified(await verify('105267'));
    expect(await world().keys('otp:state:*')).toEqual([]);
  });

  it('TC-R1-05-18 (service) the result does not show whether an account exists', async () => {
    const w = world();
    const results = [
      await request({ recipient: '9876500001' }),
      await request({ recipient: '9876500002' }),
      await request({ purpose: 'password_reset', recipient: '9876500003' }),
      await request({
        purpose: 'password_reset',
        channel: 'email',
        recipient: 'known@example.test',
      }),
      await request({ purpose: 'contact_change', recipient: '9876500004' }),
    ];
    for (const result of results) expect(result).toEqual(ACCEPTED);

    const states = await w.keys('otp:state:*');
    expect(states).toHaveLength(5);
    for (const key of states) {
      expect(Object.keys(await w.redis.hgetall(key)).sort()).toEqual([
        'expiresAt',
        'hash',
        'tries',
      ]);
    }
    expect(await state('9876500003', 'password_reset')).not.toEqual({});

    const sent = (await w.payloads())
      .map((payload) => `${payload.recipient} ${payload.templateCode}`)
      .sort();
    expect(sent).toEqual([
      '9876500001 otp_registration_sms',
      '9876500002 otp_registration_sms',
      '9876500004 otp_contact_change_sms',
      'known@example.test otp_password_reset_email',
    ]);
  });

  it('TC-R1-05-18 (decoy cannot verify) no code verifies the state of an unknown recipient', async () => {
    const unknown: Partial<Target> = { purpose: 'password_reset', recipient: '9876500003' };
    nextCode(482913);
    expect(await request(unknown)).toEqual(ACCEPTED);
    const decoy = await state('9876500003', 'password_reset');
    expect(Object.keys(decoy).sort()).toEqual(['expiresAt', 'hash', 'tries']);
    expect(/^[0-9a-f]{64}$/.test(decoy.hash ?? '')).toBe(true);

    expect(await verify('482913', unknown)).toEqual(NOT_VERIFIED);
    expect((await state('9876500003', 'password_reset')).tries).toBe('1');
    expect(await world().payloads()).toEqual([]);
  });

  it('TC-R1-05-18 (empty directory) a password reset is accepted and sends no message', async () => {
    const w = world();
    const service = w.serviceWith(createEmptyRecipientDirectory());
    const reset = await service.requestOtp(target({ purpose: 'password_reset' }));
    const registration = await service.requestOtp(target({ recipient: '9876500002' }));

    expect(reset).toEqual(ACCEPTED);
    expect(registration).toEqual(ACCEPTED);
    expect(await state('9876500001', 'password_reset')).not.toEqual({});
    expect((await w.payloads()).map((payload) => payload.recipient)).toEqual(['9876500002']);
  });

  it('TC-R1-45-01 the directory decides for staff_password_reset', async () => {
    const w = world();
    const asked: string[] = [];
    // A directory that records each question and gives the answer of the test.
    const directory = (answer: boolean): RecipientDirectory => ({
      hasAccount(input) {
        asked.push(`${input.channel}:${input.recipient}`);
        return Promise.resolve(answer);
      },
    });
    const staff: Partial<Target> = {
      purpose: 'staff_password_reset',
      channel: 'email',
      recipient: 'pa1@prb.example.test',
    };

    const unknown = await w.serviceWith(directory(false)).requestOtp(target(staff));
    expect(unknown).toEqual(ACCEPTED);
    expect(await state('pa1@prb.example.test', 'staff_password_reset', 'email')).not.toEqual({});
    expect(await w.payloads()).toEqual([]);
    expect(asked).toEqual(['email:pa1@prb.example.test']);

    await w.redis.flushall();
    asked.length = 0;
    const known = await w.serviceWith(directory(true)).requestOtp(target(staff));
    expect(known).toEqual(ACCEPTED);
    const payloads = await w.payloads();
    expect(payloads).toHaveLength(1);
    expect(payloads[0]?.templateCode).toBe('otp_staff_password_reset_email');
    expect(payloads[0]?.channel).toBe('email');
    expect(payloads[0]?.recipient).toBe('pa1@prb.example.test');
    expect(payloads[0]?.variables.code).toMatch(/^[0-9]{6}$/);
    expect(asked).toEqual(['email:pa1@prb.example.test']);

    await w.redis.flushall();
    asked.length = 0;
    const registration = await w
      .serviceWith(directory(false))
      .requestOtp(target({ recipient: '9876500002' }));
    expect(registration).toEqual(ACCEPTED);
    expect(asked).toEqual([]);
  });

  it('TC-R1-05-22 the 5th try can verify and the 6th cannot', async () => {
    nextCode(482913);
    nextCode(105267);
    await request();
    for (const code of ['000001', '000002', '000003', '000004']) {
      expect(await verify(code)).toEqual(NOT_VERIFIED);
    }
    expectVerified(await verify('482913'));

    const other = { recipient: '9876500003' };
    await request(other);
    for (const code of ['000001', '000002', '000003', '000004', '000005']) {
      expect(await verify(code, other)).toEqual(NOT_VERIFIED);
    }
    expect(await world().keys('otp:state:*')).toEqual([]);
    expect(await verify('105267', other)).toEqual(NOT_VERIFIED);
  });

  it('TC-R1-05-23 an OTP expires at its last moment', async () => {
    const w = world();
    nextCode(482913);
    nextCode(105267);
    await request();
    w.at(599.999);
    expectVerified(await verify('482913'));

    const other = { recipient: '9876500003' };
    w.at(0);
    await request(other);
    w.at(600);
    expect(await verify('105267', other)).toEqual(NOT_VERIFIED);
    expect(await state('9876500003')).toEqual({});
  });

  it('TC-R1-05-24 a code is valid only for its purpose, channel and recipient', async () => {
    nextCode(482913);
    nextCode(105267);
    const old: Partial<Target> = { purpose: 'contact_change', recipient: '9876500001' };
    const changed: Partial<Target> = { purpose: 'contact_change', recipient: '9876500003' };
    expect(await request(old)).toEqual(ACCEPTED);
    expect(await request(changed)).toEqual(ACCEPTED);

    expect(await verify('482913', changed)).toEqual(NOT_VERIFIED);
    expect(await verify('482913', { purpose: 'registration' })).toEqual(NOT_VERIFIED);
    expect(
      await verify('482913', {
        purpose: 'contact_change',
        channel: 'email',
        recipient: 'known@example.test',
      }),
    ).toEqual(NOT_VERIFIED);

    const first = await token('482913', old);
    const second = await token('105267', changed);
    expect(first).not.toBe(second);
  });

  it('TC-R1-05-27 a token is valid 1 time and only for its binding', async () => {
    const w = world();
    const targets: Target[] = [
      target(),
      target({ recipient: '9876500003' }),
      target({ channel: 'email', recipient: 'known@example.test' }),
      target({ recipient: '9876500004' }),
    ];
    const tokens: string[] = [];
    for (const [index, item] of targets.entries()) {
      nextCode(482913 + index);
      await w.service.requestOtp(item);
      tokens.push(await token(String(482913 + index), item));
    }
    const [t1 = '', t2 = '', t3 = '', t4 = ''] = tokens;
    const [b1, b2, b3, b4] = targets as [Target, Target, Target, Target];
    const consume = (item: Target, text: string) =>
      w.service.consumeVerification({ ...item, token: text });

    expect(await consume(b1, t1)).toBe(true);
    expect(await consume(b1, t1)).toBe(false);
    expect(await consume(b1, t2)).toBe(false);
    expect(await consume(b2, t2)).toBe(false);
    w.at(600);
    expect(await consume(b3, t3)).toBe(false);
    w.at(0);
    const parallel = await Promise.all([consume(b4, t4), consume(b4, t4)]);
    expect(parallel.filter(Boolean)).toHaveLength(1);

    const dump = await w.dump();
    for (const text of tokens) expect(dump.includes(text)).toBe(false);
  });

  it('TC-R1-06-106 a check of a token does not use the token and has the rules of the consume', async () => {
    const w = world();
    const b1 = target({ purpose: 'password_reset' });
    const b2 = target({ recipient: '9876500003' });
    nextCode(482913);
    await w.service.requestOtp(b1);
    const t1 = await token('482913', b1);
    nextCode(105267);
    await w.service.requestOtp(b2);
    const t2 = await token('105267', b2);
    const check = (item: Target, text: string) =>
      w.service.checkVerification({ ...item, token: text });

    // Many checks: true each time, and Redis does not change.
    const before = await w.dump();
    expect(await check(b1, t1)).toBe(true);
    expect(await check(b1, t1)).toBe(true);
    expect(await w.dump()).toBe(before);
    // Another binding, another purpose, a bad form, an unknown token: false, and no change.
    expect(await check(b1, t2)).toBe(false);
    expect(await check(b2, t1)).toBe(false);
    expect(await check(target(), t1)).toBe(false);
    expect(await check(b1, 'abc')).toBe(false);
    expect(await check(b1, 'A'.repeat(43))).toBe(false);
    expect(await w.dump()).toBe(before);
    // A wrong check does not remove the token: the consume still uses it 1 time.
    expect(await w.service.consumeVerification({ ...b1, token: t1 })).toBe(true);
    expect(await check(b1, t1)).toBe(false);
    // The end of a token: valid at its last moment, not at its end.
    w.at(599.999);
    expect(await check(b2, t2)).toBe(true);
    w.at(600);
    expect(await check(b2, t2)).toBe(false);
    // A bad target throws NotifyError before a Redis command.
    const error: unknown = await check(target({ channel: 'fax' as 'sms' }), t2).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(NotifyError);
    expect((error as NotifyError).code).toBe('invalid_channel');
  });

  it('TC-R1-05-28 (service) the cooldown is for all purposes of 1 recipient but password_reset', async () => {
    const w = world();
    expect(await request()).toEqual(ACCEPTED);
    w.at(59);
    expect(await request()).toEqual({ status: 'limited', retryAfterSeconds: 1 });
    w.at(60);
    expect(await request()).toEqual(ACCEPTED);
    w.at(70);
    expect(await request({ purpose: 'contact_change' })).toEqual({
      status: 'limited',
      retryAfterSeconds: 50,
    });
    expect(await request({ channel: 'email', recipient: 'known@example.test' })).toEqual(ACCEPTED);
  });

  it.each([
    ['with an account', '9876500001'],
    ['with no account', '9876500003'],
  ])(
    'TC-R1-122-05 (%s) the reset and the other purposes have separate wait times',
    async (_case, recipient) => {
      const w = world();
      const reset = { purpose: 'password_reset', recipient } as const;
      const waits = (retryAfterSeconds: number) => ({ status: 'limited', retryAfterSeconds });
      // The reset first: no wait for another purpose.
      expect(await request(reset)).toEqual(ACCEPTED);
      w.at(10);
      expect(await request({ recipient })).toEqual(ACCEPTED);
      // Each wait time ends 60 s after its own request.
      w.at(20);
      expect(await request(reset)).toEqual(waits(40));
      expect(await request({ recipient })).toEqual(waits(50));
      expect(await request({ recipient, purpose: 'application_edit' })).toEqual(waits(50));
      w.at(60);
      expect(await request(reset)).toEqual(ACCEPTED);
      expect(await request({ recipient })).toEqual(waits(10));
      w.at(70);
      expect(await request({ recipient })).toEqual(ACCEPTED);
      // The other way: a wait of another purpose does not refuse the reset.
      w.at(125);
      expect(await request(reset)).toEqual(ACCEPTED);
    },
  );

  it('TC-R1-122-07 15 codes for 1 recipient in 1 day, for all purposes but the resets together', async () => {
    const w = world();
    const edit = { purpose: 'application_edit' } as const;
    // 5 codes in each of 3 hours: T0 is 10:00 UTC.
    for (let index = 0; index < 15; index += 1) {
      w.at(Math.floor(index / 5) * 3600 + (index % 5) * 60);
      expect(await request(index % 2 === 0 ? {} : edit)).toEqual(ACCEPTED);
    }
    // The day ends at 00:00 IST, 8 hours 30 minutes after T0. The limit of 1 hour is free again.
    const day = 30_600;
    w.at(3 * 3600);
    const before = await w.dump();
    for (const change of [{}, edit]) {
      expect(await request(change)).toEqual({
        status: 'limited',
        retryAfterSeconds: day - 3 * 3600,
        dayLimit: true,
      });
    }
    expect(await w.dump()).toBe(before);
    expect(await request({ recipient: '9876500003' })).toEqual(ACCEPTED);
    w.at(day - 1);
    expect(await request()).toEqual({ status: 'limited', retryAfterSeconds: 1, dayLimit: true });
    w.at(day);
    expect(await request()).toEqual(ACCEPTED);
  });

  it.each([
    ['1 hour', { OTP_RECIPIENT_LIMIT: '2' }, 3600 - 120, {}],
    ['1 day', { OTP_RECIPIENT_DAY_LIMIT: '2' }, 30_600 - 120, { dayLimit: true }],
  ] as const)(
    'TC-R1-122-20 (%s) each reset has its own count, and the other purposes have 1 count',
    async (_name, settings, retryAfterSeconds, mark) => {
      const groups = [
        [{ purpose: 'password_reset' }, { purpose: 'password_reset' }],
        [{ purpose: 'staff_password_reset' }, { purpose: 'staff_password_reset' }],
        [{ purpose: 'registration' }, { purpose: 'application_edit' }],
      ] as const;
      // Each group is the first one that uses all its codes.
      for (const [index, first] of groups.entries()) {
        const w = world();
        w.configure(settings);
        const recipient = `987650003${String(index)}`;
        for (const [turn, purpose] of first.entries()) {
          w.at(turn * 60);
          expect(await request({ recipient, ...purpose })).toEqual(ACCEPTED);
        }
        w.at(120);
        for (const purpose of first) {
          expect(await request({ recipient, ...purpose })).toEqual({
            status: 'limited',
            retryAfterSeconds,
            ...mark,
          });
        }
        // The 2 other groups: 2 codes each, then the same limit. The staff reset and the other
        // purposes have 1 wait time together.
        const others = groups.filter((group) => group !== first);
        for (const [place, group] of others.entries()) {
          for (const [turn, purpose] of group.entries()) {
            w.at(120 + (place * 2 + turn) * 60);
            expect(await request({ recipient, ...purpose })).toEqual(ACCEPTED);
          }
        }
        w.at(360);
        for (const purpose of others.flat()) {
          expect(await request({ recipient, ...purpose })).toEqual({
            status: 'limited',
            retryAfterSeconds: retryAfterSeconds - 240,
            ...mark,
          });
        }
      }
    },
  );

  it('TC-R1-122-14 only the limit of the day marks a refusal', async () => {
    const w = world();
    w.configure({ OTP_RECIPIENT_LIMIT: '2', OTP_RECIPIENT_DAY_LIMIT: '3' });
    const marks: unknown[] = [];
    // Accepted, the wait time, accepted, the limit of 1 hour, accepted, the limit of the day.
    for (const at of [0, 30, 60, 120, 3600, 3660]) {
      w.at(at);
      const result = await request();
      marks.push(result.status === 'limited' ? Object.hasOwn(result, 'dayLimit') : 'accepted');
    }
    expect(marks).toEqual(['accepted', false, 'accepted', false, 'accepted', true]);
  });

  it('TC-R1-122-08 requests at the same time do not pass the limit of the day', async () => {
    const w = world();
    w.configure({ OTP_RECIPIENT_LIMIT: '100' });
    for (let index = 0; index < 14; index += 1) {
      w.at(index * 60);
      expect(await request()).toEqual(ACCEPTED);
    }
    // The 15th code, then no code: at the 2nd time no wait time runs, only the limit of the day.
    for (const [minute, accepted] of [
      [14, 1],
      [15, 0],
    ] as const) {
      w.at(minute * 60);
      const results = await Promise.all(Array.from({ length: 20 }, () => request()));
      expect(results.filter((result) => result.status === 'accepted')).toHaveLength(accepted);
    }
    const key = otpRecipientDayCounterKey(
      'registration',
      hashOf('sms', '9876500001'),
      windowNumber(new Date(T0), 86_400),
    );
    expect(await w.redis.get(key)).toBe('15');
    // The TTL is only for the clean-up: the day and 60 s.
    const ttl = await w.redis.ttl(key);
    expect(ttl).toBeGreaterThan(86_400);
    expect(ttl).toBeLessThanOrEqual(86_460);
  });

  it('TC-R1-05-29 (service) 5 sends for each recipient in 1 window', async () => {
    const w = world();
    for (let index = 0; index < 5; index += 1) {
      w.at(index * 60);
      const result = await request({
        ip: index % 2 === 0 ? IPA : IPB,
        purpose: index % 2 === 0 ? 'registration' : 'application_edit',
      });
      expect(result).toEqual(ACCEPTED);
    }
    w.at(300);
    expect(await request()).toEqual({ status: 'limited', retryAfterSeconds: 3300 });
    w.at(3599);
    expect(await request()).toEqual({ status: 'limited', retryAfterSeconds: 1 });
    w.at(3600);
    expect(await request()).toEqual(ACCEPTED);
  });

  // Owner decision O12: the default of OTP_IP_LIMIT is 120 and of OTP_VERIFY_IP_LIMIT 240.
  it('TC-R1-05-30 (service) 120 requests for each IP address, and a refused request changes nothing', async () => {
    const w = world();
    for (const recipient of numbers(9876510000, 120)) {
      expect(await request({ recipient })).toEqual(ACCEPTED);
    }
    const before = await w.dump();
    expect(await request({ recipient: '9876510120' })).toEqual({
      status: 'limited',
      retryAfterSeconds: 600,
    });
    expect(await w.dump()).toBe(before);

    expect(await request({ recipient: '9876510121', ip: IPB })).toEqual(ACCEPTED);
    w.at(599);
    expect(await request({ recipient: '9876510122' })).toEqual({
      status: 'limited',
      retryAfterSeconds: 1,
    });
    w.at(600);
    expect(await request({ recipient: '9876510122' })).toEqual(ACCEPTED);
    expect(await request({ recipient: '9876510120', ip: IPB })).toEqual(ACCEPTED);
    expect(await recipientCounter('9876510120', 600)).toBe('1');
  });

  it('TC-R1-05-33 (service) 240 verifies for each IP address', async () => {
    const all = numbers(9876520000, 49);
    for (const recipient of all) {
      nextCode(482913);
      expect(await request({ recipient, ip: IPB })).toEqual(ACCEPTED);
    }
    for (const recipient of all.slice(0, 48)) {
      for (const code of ['000001', '000002', '000003', '000004', '000005']) {
        expect(await verify(code, { recipient })).toEqual(NOT_VERIFIED);
      }
    }
    const last = { recipient: '9876520048' };
    expect(await verify('482913', last)).toEqual({ status: 'limited', retryAfterSeconds: 600 });
    expect((await state('9876520048')).tries).toBe('0');
    expectVerified(await verify('482913', { ...last, ip: IPB }));
  });

  it('TC-R1-05-35 (service) 20 requests at the same time give 1 OTP', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => request()));
    expect(results.filter((result) => result.status === 'accepted')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'limited')).toHaveLength(19);
    expect(await world().queue.getJobs()).toHaveLength(1);
    expect(await recipientCounter('9876500001')).toBe('1');
    expect(await ipCounter('req', IPA)).toBe('1');
  });

  // The test case has the IP limit 30 (before owner decision O12): the test sets it.
  it('TC-R1-05-36 (service) 40 requests at the same time do not pass the IP limit', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '30' });
    const all = numbers(9876530000, 40);
    const results = await Promise.all(all.map((recipient) => request({ recipient })));
    expect(results.filter((result) => result.status === 'accepted')).toHaveLength(30);
    expect(await w.keys('otp:state:*')).toHaveLength(30);
    expect(await w.queue.getJobs()).toHaveLength(30);
    expect(await ipCounter('req', IPA)).toBe('30');
    const refused = all.filter((_, index) => results[index]?.status === 'limited');
    expect(refused).toHaveLength(10);
    for (const recipient of refused) expect(await recipientCounter(recipient)).toBeNull();
  });

  it('TC-R1-05-37 (service) 10 right verifies at the same time give 1 token', async () => {
    nextCode(482913);
    await request();
    const results = await Promise.all(Array.from({ length: 10 }, () => verify('482913')));
    const right = results.filter((result) => 'verified' in result && result.verified);
    expect(right).toHaveLength(1);
    expect(results.filter((result) => 'verified' in result && !result.verified)).toHaveLength(9);
    expect(await world().keys('otp:token:*')).toHaveLength(1);
    expect(await world().keys('otp:state:*')).toEqual([]);
  });

  it('TC-R1-05-38 20 wrong verifies at the same time use 5 tries', async () => {
    nextCode(482913);
    await request();
    vi.mocked(timingSafeEqual).mockClear();
    const codes = numbers(1, 20).map((code) => code.padStart(6, '0'));
    const results = await Promise.all(codes.map((code) => verify(code)));
    for (const result of results) expect(result).toEqual(NOT_VERIFIED);
    expect(vi.mocked(timingSafeEqual).mock.calls.length).toBeLessThanOrEqual(5);
    expect(await world().keys('otp:state:*')).toEqual([]);
    expect(await verify('482913')).toEqual(NOT_VERIFIED);
  });

  it('TC-R1-05-14 (service) a bad input throws NotifyError before a Redis command', async () => {
    const w = world();
    const before = await w.dump();
    const bad: [string, () => Promise<unknown>][] = [
      ['invalid_purpose', () => request({ purpose: 'login' as Purpose })],
      ['invalid_channel', () => request({ channel: 'whatsapp' as 'sms' })],
      ['invalid_recipient', () => request({ recipient: '5876500001' })],
      ['invalid_ip', () => request({ ip: 'fe80::1%eth0' })],
      ['invalid_purpose', () => verify('482913', { purpose: 'login' as Purpose })],
      ['invalid_recipient', () => verify('482913', { recipient: 'known@' })],
      ['invalid_code', () => verify('48291')],
      ['invalid_code', () => verify('৪৮২৯১৩')],
      ['invalid_ip', () => verify('482913', { ip: 'not an address' })],
      [
        'invalid_channel',
        () => w.service.consumeVerification({ ...target({ channel: 'fax' as 'sms' }), token: '' }),
      ],
    ];
    for (const [code, call] of bad) {
      const error: unknown = await call().then(
        () => null,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(NotifyError);
      expect((error as NotifyError).code).toBe(code);
    }
    const shortToken = await w.service.consumeVerification({ ...target(), token: 'abc' });
    expect(shortToken).toBe(false);
    expect(await w.dump()).toBe(before);
  });
});
