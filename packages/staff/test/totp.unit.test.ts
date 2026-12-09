// RFC 6238 (HMAC-SHA-1, 6 digits, a step of 30 s). No TOTP library. The secret of RFC 6238
// Appendix B is the only fixed secret of the item: it is the public test vector of the RFC.
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TOTP_ISSUER,
  base32Decode,
  base32Encode,
  matchTotpStep,
  newTotpSecret,
  otpauthUri,
  totpCode,
  totpStepOf,
} from '../src/index.js';

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return { ...real, randomBytes: vi.fn(real.randomBytes) };
});

const T0 = Date.parse('2026-12-08T10:00:00.000Z');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the TOTP codes', () => {
  it('TC-R1-07-26 the codes of RFC 6238 Appendix B and new secrets from randomBytes', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
    const vectors: [number, string][] = [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
      [20000000000, '353130'],
    ];
    for (const [seconds, expected] of vectors) {
      expect(totpCode(secret, totpStepOf(seconds * 1000))).toBe(expected);
    }
    expect(totpStepOf(T0)).toBe(Math.floor(T0 / 30000));

    const random = vi.spyOn(Math, 'random');
    vi.mocked(randomBytes).mockClear();
    const secrets = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      const next = newTotpSecret();
      expect(next).toMatch(/^[A-Z2-7]{32}$/);
      secrets.add(next);
    }
    expect(secrets.size).toBe(1000);
    expect(vi.mocked(randomBytes)).toHaveBeenCalledWith(20);
    expect(random).not.toHaveBeenCalled();
  });

  it('TC-R1-07-26 (base32) RFC 4648 with no padding, and a bad text is refused', () => {
    expect(base32Encode(Buffer.from('foobar', 'ascii'))).toBe('MZXW6YTBOI');
    expect(base32Encode(Buffer.from('f', 'ascii'))).toBe('MY');
    expect(base32Decode('MZXW6YTBOI').toString('ascii')).toBe('foobar');
    const bytes = randomBytes(20);
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
    for (const bad of ['', 'MZXW6YTBO1', 'mzxw6ytboi', 'MZXW6YTBOI=']) {
      expect(() => base32Decode(bad)).toThrow(new Error('totp_secret_invalid'));
    }
  });

  it('TC-R1-07-26 (window) matchTotpStep accepts only s-1, s and s+1', () => {
    const secret = newTotpSecret();
    const s = totpStepOf(T0);
    for (const delta of [-1, 0, 1]) {
      expect(matchTotpStep(secret, totpCode(secret, s + delta), T0)).toBe(s + delta);
    }
    const near = new Set([-1, 0, 1].map((delta) => totpCode(secret, s + delta)));
    for (const delta of [-3, -2, 2, 3]) {
      const code = totpCode(secret, s + delta);
      if (!near.has(code)) expect(matchTotpStep(secret, code, T0)).toBeUndefined();
    }
    // The code of another secret, and texts that are not 6 digits.
    const other = totpCode(newTotpSecret(), s);
    if (!near.has(other)) expect(matchTotpStep(secret, other, T0)).toBeUndefined();
    const right = totpCode(secret, s);
    for (const bad of ['', right.slice(1), `${right}0`, ` ${right}`, 'abcdef', '12345６']) {
      expect(matchTotpStep(secret, bad, T0)).toBeUndefined();
    }
    // A code is 6 digits with the leading zeros.
    for (let step = s; step < s + 50; step += 1) {
      expect(totpCode(secret, step)).toMatch(/^\d{6}$/);
    }
  });

  it('TC-R1-07-26 (uri) otpauthUri has the form of the notes', () => {
    const secret = newTotpSecret();
    expect(TOTP_ISSUER).toBe('WBPRB Console');
    expect(otpauthUri('sa1@prb.example.test', secret)).toBe(
      `otpauth://totp/WBPRB%20Console:sa1%40prb.example.test?secret=${secret}` +
        '&issuer=WBPRB%20Console&algorithm=SHA1&digits=6&period=30',
    );
    expect(otpauthUri('a+b@prb.example.test', secret)).toContain(':a%2Bb%40prb.example.test?');
  });
});
