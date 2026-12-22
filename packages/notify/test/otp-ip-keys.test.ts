// The IP limit of the OTP service with the keyed hash of the IP limit key in the key names (R1-71,
// Review Focus 5): Redis has no IP address, the limit rules of R1-05 do not change, and the old key
// names with the address in clear are not read and not changed.
import { randomInt } from 'node:crypto';
import { notifyTestEnv } from '@prb/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotifyError, otpStateKey, recipientHash } from '../src/index.js';
import type { OtpRequestResult, OtpTarget, OtpVerifyResult, Purpose } from '../src/index.js';
import {
  IP6A,
  IP6B,
  IP6C,
  IPA,
  IPB,
  IPM,
  KEYRE,
  expectNoClear,
  ipCounterKey,
  useOtpWorld,
} from './support/otp-world.js';
import type { OtpWorld } from './support/otp-world.js';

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
const LIMITED = { status: 'limited', retryAfterSeconds: 600 };
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const W0 = 2994396;
const RUNS = Array.from({ length: 10 }, (_, index) => index + 1);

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

function state(
  recipient = '9876500001',
  purpose: Purpose = 'registration',
): Promise<Record<string, string>> {
  const w = world();
  return w.redis.hgetall(otpStateKey(purpose, recipientHash(w.env.OTP_HMAC_KEY, 'sms', recipient)));
}

function counter(kind: 'req' | 'verify', ip: string, window = W0): Promise<string | null> {
  const w = world();
  return w.redis.get(ipCounterKey(w.env.OTP_HMAC_KEY, kind, ip, window));
}

// The 10-digit numbers from first to first + count - 1.
function numbers(first: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) => String(first + index));
}

interface SentCommand {
  name: string;
  args: string[];
}

// REDISCMD: records each command of the client of the service (the name in lower case and the
// arguments as text). The dump of the world uses another client and adds no entry.
function recordCommands(w: OtpWorld): {
  sent: () => SentCommand[];
  clear: () => void;
  stop: () => void;
} {
  const spy = vi.spyOn(w.redis, 'sendCommand');
  return {
    sent: () =>
      spy.mock.calls.map(([command]) => ({
        name: command.name.toLowerCase(),
        args: command.args.map((arg) => String(arg)),
      })),
    clear: () => {
      spy.mockClear();
    },
    stop: () => {
      spy.mockRestore();
    },
  };
}

async function expectHashedKeys(w: OtpWorld): Promise<void> {
  for (const key of await w.keys('otp:ip:*')) expect(key).toMatch(KEYRE);
}

beforeEach(() => {
  vi.mocked(randomInt).mockClear();
});

describe('the IP hash in the Redis keys of the OTP limit', () => {
  it('TC-R1-71-10 Redis has the IP hash and no IP address after a request and 2 verifies', async () => {
    const w = world();
    const K1 = w.env.OTP_HMAC_KEY;
    nextCode(482913);
    expect(await request()).toEqual(ACCEPTED);
    const reqKey = ipCounterKey(K1, 'req', IPA, W0);
    expect(await w.keys('otp:ip:*')).toEqual([reqKey]);
    expect(await w.redis.get(reqKey)).toBe('1');
    const ttl = await w.redis.ttl(reqKey);
    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(660);
    const check = async (token?: string) => {
      await expectHashedKeys(w);
      const dump = await w.dump();
      expectNoClear(dump);
      expect(dump).not.toContain(K1);
      expect(dump).not.toContain('482913');
      if (token !== undefined) expect(dump).not.toContain(token);
    };
    await check();

    expect(await verify('000001')).toEqual(NOT_VERIFIED);
    await check();

    const result = await verify('482913');
    expect('verified' in result && result.verified).toBe(true);
    const token = 'verificationToken' in result ? result.verificationToken : '';
    expect(token).toMatch(TOKEN);
    expect(await counter('verify', IPA)).toBe('2');
    expect(await w.keys('otp:ip:*')).toHaveLength(2);
    await check(token);
  });

  it('TC-R1-71-11 the /64 group and the IPv4-mapped address share 1 hashed key', async () => {
    const w = world();
    const ips = [IP6A, IP6B, '2001:DB8:1:2::abcd', IP6C, IPA, IPM];
    const recipients = numbers(9876511000, 6);
    for (const [index, ip] of ips.entries()) {
      expect(await request({ recipient: recipients[index] ?? '', ip })).toEqual(ACCEPTED);
    }
    expect(await verify('000001', { recipient: '9876511000', ip: IP6B })).toEqual(NOT_VERIFIED);
    expect(await counter('req', IP6A)).toBe('3');
    expect(await counter('req', IP6C)).toBe('1');
    expect(await counter('req', IPA)).toBe('2');
    expect(await counter('verify', IP6A)).toBe('1');
    expect(await w.keys('otp:ip:*')).toHaveLength(4);
    await expectHashedKeys(w);
    expectNoClear(await w.dump());
  });

  it('TC-R1-71-12 120 requests for each IP address, then limited until the window ends', async () => {
    const w = world();
    for (const recipient of numbers(9876510000, 120)) {
      expect(await request({ recipient })).toEqual(ACCEPTED);
    }
    expect(await counter('req', IPA)).toBe('120');
    const before = await w.dump();
    expect(await request({ recipient: '9876510120' })).toEqual(LIMITED);
    expect(await w.dump()).toBe(before);
    expect(await request({ recipient: '9876510121', ip: IPB })).toEqual(ACCEPTED);
    w.at(599);
    expect(await request({ recipient: '9876510122' })).toEqual({
      status: 'limited',
      retryAfterSeconds: 1,
    });
    w.at(600);
    expect(await request({ recipient: '9876510122' })).toEqual(ACCEPTED);
    expect(await counter('req', IPA, W0 + 1)).toBe('1');
  });

  it('TC-R1-71-13 240 verifies for each IP address, then limited', async () => {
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
    expect(await counter('verify', IPA)).toBe('240');
    const last = { recipient: '9876520048' };
    expect(await verify('482913', last)).toEqual(LIMITED);
    expect((await state('9876520048')).tries).toBe('0');
    const result = await verify('482913', { ...last, ip: IPB });
    expect('verified' in result && result.verified).toBe(true);
  });

  it('TC-R1-71-14 the addresses of 1 /64 and the IPv4-mapped address share 1 limit', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '30' });
    const first = numbers(9876514000, 32);
    for (const recipient of first.slice(0, 15)) {
      expect(await request({ recipient, ip: IP6A })).toEqual(ACCEPTED);
    }
    for (const recipient of first.slice(15, 30)) {
      expect(await request({ recipient, ip: IP6B })).toEqual(ACCEPTED);
    }
    expect(await request({ recipient: first[30] ?? '', ip: '2001:db8:1:2::abcd' })).toEqual(
      LIMITED,
    );
    expect(await request({ recipient: first[31] ?? '', ip: IP6C })).toEqual(ACCEPTED);

    // A new world: no key of the first part.
    await w.redis.flushall();
    const second = numbers(9876515000, 31);
    for (const recipient of second.slice(0, 15)) {
      expect(await request({ recipient, ip: IPA })).toEqual(ACCEPTED);
    }
    for (const recipient of second.slice(15, 30)) {
      expect(await request({ recipient, ip: IPM })).toEqual(ACCEPTED);
    }
    expect(await request({ recipient: second[30] ?? '', ip: '::ffff:cb00:7107' })).toEqual(LIMITED);
  });

  it.each(RUNS)(
    'TC-R1-71-15 (a) run %i: 40 requests at the same time from 1 address give 30',
    async () => {
      const w = world();
      w.configure({ OTP_IP_LIMIT: '30' });
      const all = numbers(9876530000, 40);
      const results = await Promise.all(all.map((recipient) => request({ recipient })));
      expect(results.filter((result) => result.status === 'accepted')).toHaveLength(30);
      expect(results.filter((result) => result.status === 'limited')).toHaveLength(10);
      expect(await counter('req', IPA)).toBe('30');
      expect(await w.keys('otp:state:*')).toHaveLength(30);
      expect(await w.queue.getJobs()).toHaveLength(30);
    },
  );

  it.each(RUNS)(
    'TC-R1-71-15 (b) run %i: 40 requests at the same time from 1 /64 give 30',
    async () => {
      const w = world();
      w.configure({ OTP_IP_LIMIT: '30' });
      const ips = [IP6A, IP6B, '2001:db8:1:2::abcd', '2001:db8:1:2::abce'];
      const all = numbers(9876531000, 40);
      const results = await Promise.all(
        all.map((recipient, index) => request({ recipient, ip: ips[index % 4] ?? '' })),
      );
      expect(results.filter((result) => result.status === 'accepted')).toHaveLength(30);
      expect(results.filter((result) => result.status === 'limited')).toHaveLength(10);
      const keys = await w.keys('otp:ip:req:*');
      expect(keys).toHaveLength(1);
      expect(await w.redis.get(keys[0] ?? '')).toBe('30');
    },
  );

  it('TC-R1-71-16 a double request and a repeated verify count as R1-05', async () => {
    nextCode(482913);
    nextCode(482913);
    const results = await Promise.all([request(), request()]);
    expect(results.filter((result) => result.status === 'accepted')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'limited')).toHaveLength(1);
    expect(await counter('req', IPA)).toBe('1');
    expect(await verify('000001')).toEqual(NOT_VERIFIED);
    expect(await verify('000001')).toEqual(NOT_VERIFIED);
    expect(await counter('verify', IPA)).toBe('2');
    expect((await state()).tries).toBe('2');
  });

  it('TC-R1-71-17 the old keys with the clear address are not read and not changed', async () => {
    const w = world();
    const old: [string, string][] = [
      ['otp:ip:req:203.0.113.7:2994396', '120'],
      ['otp:ip:verify:203.0.113.7:2994396', '240'],
      ['otp:ip:req:2001:db8:1:2::/64:2994396', '120'],
    ];
    for (const [key, value] of old) await w.redis.set(key, value, 'EX', 660);
    const before = new Map<string, { value: string | null; ttl: number }>();
    for (const [key] of old) {
      before.set(key, { value: await w.redis.get(key), ttl: await w.redis.ttl(key) });
    }

    const commands = recordCommands(w);
    w.at(1);
    expect(await request({ recipient: '9876512000' })).toEqual(ACCEPTED);
    expect(await request({ recipient: '9876512001', ip: IP6A })).toEqual(ACCEPTED);
    expect(await verify('000001', { recipient: '9876512000' })).toEqual(NOT_VERIFIED);
    const sent = commands.sent();
    commands.stop();

    expect(await counter('req', IPA)).toBe('1');
    expect(await counter('req', IP6A)).toBe('1');
    expect(await counter('verify', IPA)).toBe('1');
    for (const [key, value] of old) {
      expect(await w.redis.get(key)).toBe(value);
      expect(await w.redis.ttl(key)).toBeLessThanOrEqual(before.get(key)?.ttl ?? -1);
    }
    expect(sent.length).toBeGreaterThan(0);
    for (const command of sent) {
      expect(['scan', 'keys', 'del', 'expire']).not.toContain(command.name);
      for (const arg of command.args) {
        for (const prefix of ['otp:ip:req:203.', 'otp:ip:verify:203.', 'otp:ip:req:2001:']) {
          expect(arg.startsWith(prefix)).toBe(false);
        }
      }
    }
  });

  it('TC-R1-71-18 2 services with 1 key share the count, and a new key starts it again', async () => {
    const w = world();
    const S1 = w.service;
    const S2 = w.serviceWithEnv({});
    const K2 = notifyTestEnv().OTP_HMAC_KEY;
    expect(K2).not.toBe(w.env.OTP_HMAC_KEY);
    const S3 = w.serviceWithEnv({ OTP_HMAC_KEY: K2 });
    const all = numbers(9876516000, 123);
    for (const [index, recipient] of all.slice(0, 120).entries()) {
      const service = index < 60 ? S1 : S2;
      expect(await service.requestOtp(target({ recipient }))).toEqual(ACCEPTED);
    }
    expect(await counter('req', IPA)).toBe('120');
    expect(await S1.requestOtp(target({ recipient: all[120] ?? '' }))).toEqual(LIMITED);
    expect(await S2.requestOtp(target({ recipient: all[121] ?? '' }))).toEqual(LIMITED);
    expect(await S3.requestOtp(target({ recipient: all[122] ?? '' }))).toEqual(ACCEPTED);
    expect(await w.redis.get(ipCounterKey(K2, 'req', IPA, W0))).toBe('1');
  });

  it('TC-R1-71-19 an address that is not valid gives invalid_ip and no Redis command', async () => {
    const w = world();
    const commands = recordCommands(w);
    // 1 valid request first: the scripts are then loaded.
    expect(await request()).toEqual(ACCEPTED);
    const validKeys = await w.keys('otp:ip:*');
    expect(validKeys).toHaveLength(1);
    commands.clear();
    const bad = [
      '',
      '203.0.113.7%eth0',
      'fe80::1%eth0',
      '২০৩.০.১১৩.৭',
      '203.0.113.256',
      ' 203.0.113.7',
      '203.0.113.7:8080',
      "203.0.113.7' or 1=1 --",
      '*',
      '1'.repeat(4096),
    ];
    const calls = (ip: string): (() => Promise<unknown>)[] => [
      () => request({ recipient: '9876513000', ip }),
      () => verify('000001', { recipient: '9876513000', ip }),
    ];
    for (const ip of bad) {
      for (const call of calls(ip)) {
        const error: unknown = await call().then(
          () => null,
          (reason: unknown) => reason,
        );
        expect(error).toBeInstanceOf(NotifyError);
        expect((error as NotifyError).code).toBe('invalid_ip');
        expect((error as NotifyError).message).toBe('invalid_ip');
        expect(commands.sent()).toEqual([]);
      }
    }
    commands.stop();
    expect(await w.keys('otp:ip:*')).toEqual(validKeys);
  });
});
