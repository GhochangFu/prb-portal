import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { testPassword } from '@prb/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { generateOtpCode, otpHash, otpHashMatches } from '../src/index.js';
import type { OtpHashInput } from '../src/index.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    randomInt: vi.fn(real.randomInt),
    timingSafeEqual: vi.fn(real.timingSafeEqual),
  };
});

describe('the OTP code and its keyed hash', () => {
  let mathRandom: MockInstance<() => number>;

  beforeEach(() => {
    vi.mocked(randomInt).mockClear();
    vi.mocked(timingSafeEqual).mockClear();
    mathRandom = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random');
    });
  });

  afterEach(() => {
    mathRandom.mockRestore();
  });

  it('TC-R1-05-07 the code comes from randomInt', () => {
    const results: string[] = [];
    for (const value of [42, 0, 999999, 482913]) {
      vi.mocked(randomInt).mockClear();
      vi.mocked(randomInt).mockReturnValueOnce(value as never);
      results.push(generateOtpCode());
      expect(vi.mocked(randomInt)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(randomInt)).toHaveBeenCalledWith(0, 1000000);
    }
    expect(results).toEqual(['000042', '000000', '999999', '482913']);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('TC-R1-05-08 200,000 codes have an even spread', () => {
    const counts = Array.from({ length: 6 }, () => new Array<number>(10).fill(0));
    const codes = new Set<string>();
    for (let i = 0; i < 200_000; i += 1) {
      const code = generateOtpCode();
      expect(/^[0-9]{6}$/.test(code)).toBe(true);
      codes.add(code);
      for (let position = 0; position < 6; position += 1) {
        const row = counts[position];
        if (row === undefined) throw new Error('no row');
        row[Number(code.charAt(position))] = (row[Number(code.charAt(position))] ?? 0) + 1;
      }
    }
    for (const row of counts) {
      for (const count of row) {
        expect(count).toBeGreaterThanOrEqual(19_000);
        expect(count).toBeLessThanOrEqual(21_000);
      }
    }
    expect(codes.size).toBeGreaterThanOrEqual(175_000);
    vi.mocked(randomInt).mockClear();
  });

  it('TC-R1-05-09 the hash is a keyed hash of purpose, channel, recipient and code', () => {
    const k1 = testPassword('otp-hmac');
    const k2 = testPassword('otp-hmac');
    const same: OtpHashInput = {
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
      code: '482913',
    };
    const first = otpHash(k1, same);
    expect(first).toBeInstanceOf(Buffer);
    expect(first.length).toBe(32);
    expect(
      first.equals(
        createHmac('sha256', k1).update('otp:registration:sms:9876500001:482913').digest(),
      ),
    ).toBe(true);
    expect(first.equals(createHash('sha256').update('482913').digest())).toBe(false);

    const changed = [
      otpHash(k1, { ...same, purpose: 'password_reset' }),
      otpHash(k1, { ...same, channel: 'email' }),
      otpHash(k1, { ...same, recipient: '9876500003' }),
      otpHash(k1, { ...same, code: '482914' }),
      otpHash(k2, same),
    ];
    const all = [first, ...changed].map((hash) => hash.toString('hex'));
    expect(new Set(all).size).toBe(6);

    const storedHex = first.toString('hex');
    for (const [code, expected] of [
      ['482913', true],
      ['482914', false],
    ] as const) {
      vi.mocked(timingSafeEqual).mockClear();
      expect(otpHashMatches(storedHex, otpHash(k1, { ...same, code }))).toBe(expected);
      expect(vi.mocked(timingSafeEqual)).toHaveBeenCalledTimes(1);
      const [a, b] = vi.mocked(timingSafeEqual).mock.calls[0] ?? [];
      expect((a as Buffer).length).toBe(32);
      expect((b as Buffer).length).toBe(32);
    }
  });

  it('TC-R1-05-09 (stored text) a stored text that is not 64 hex characters gives false', () => {
    const k1 = testPassword('otp-hmac');
    const candidate = otpHash(k1, {
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
      code: '482913',
    });
    const hex = candidate.toString('hex');
    for (const stored of ['', hex.slice(0, 62), `${hex}00`, `${hex.slice(0, 63)}g`]) {
      expect(otpHashMatches(stored, candidate)).toBe(false);
    }
    expect(otpHashMatches(hex, candidate.subarray(0, 16))).toBe(false);
  });
});
