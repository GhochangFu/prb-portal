// The cookie codec of the trusted device (R1-70, planner decision P2). The value is
// <token>.<sig>: 32 random bytes and the HMAC-SHA256 of a label and the token, each in base64url
// (43 characters). A value of a bad form or with a bad signature is no trust. No Redis.
import crypto from 'node:crypto';
import { testPassword } from '@prb/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  STAFF_TRUST_COOKIE,
  TRUST_COOKIE,
  makeTrustValue,
  readTrustValue,
  trustCookieText,
  trustTokenOf,
} from '../src/common/login-trust/trust-cookie.js';

const KC = testPassword('kc');
const KS = testPassword('ks');
const FORM = /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/;
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// value with the character at position i changed to another character of the base64url set.
function changed(value: string, i: number): string {
  const old = value.charAt(i);
  const next = BASE64URL.charAt((BASE64URL.indexOf(old) + 1) % BASE64URL.length);
  return value.slice(0, i) + next + value.slice(i + 1);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('trust cookie codec', () => {
  it('TC-R1-70-01 the trust value is signed, has 87 characters and names no account', () => {
    // (a) 1000 values, each different, each read gives its token.
    const values: string[] = [];
    for (let i = 0; i < 1000; i += 1) {
      const { token, value } = makeTrustValue(KC);
      expect(value).toMatch(FORM);
      expect(value.startsWith(`${token}.`)).toBe(true);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
      expect(readTrustValue(KC, value)).toBe(token);
      values.push(value);
    }
    expect(new Set(values).size).toBe(1000);

    // (b) A well-formed value runs timingSafeEqual 1 time; a value of another form 0 times.
    const spy = vi.spyOn(crypto, 'timingSafeEqual');
    const value = values[0] ?? '';
    const read = (text: string, calls: number): void => {
      spy.mockClear();
      expect(() => readTrustValue(KC, text)).not.toThrow();
      spy.mockClear();
      expect(readTrustValue(KC, text), text).toBeNull();
      expect(spy, text).toHaveBeenCalledTimes(calls);
    };
    for (let i = 0; i < value.length; i += 1) {
      if (i === 43) continue;
      read(changed(value, i), 1);
    }
    const staffValue = makeTrustValue(KS).value;
    read(staffValue, 1);
    read(`u1${value.slice(2)}`, 1);
    const sessionToken = crypto.randomBytes(32).toString('base64url');
    for (const bad of [
      value.slice(0, 86),
      `${value}A`,
      '',
      'A'.repeat(4096),
      `+${value.slice(1)}`,
      `/${value.slice(1)}`,
      `${value.slice(0, 86)}=`,
      ` ${value.slice(1)}`,
      value.replace('.', 'A'),
      `${value.slice(0, 10)}.${value.slice(11)}`,
      'null',
      sessionToken,
    ]) {
      read(bad, 0);
    }

    // The trust token of a Cookie header.
    const token = readTrustValue(KC, value);
    const forged = changed(value, 50);
    for (const header of [
      undefined,
      'a=b; c=d',
      `prb_trust=${value}`,
      `${STAFF_TRUST_COOKIE}=${value}`,
      `${TRUST_COOKIE}=`,
      `${TRUST_COOKIE}=${value}; ${TRUST_COOKIE}=${forged}`,
      `${TRUST_COOKIE}=${forged}; ${TRUST_COOKIE}=${value}`,
    ]) {
      expect(trustTokenOf(header, TRUST_COOKIE, KC), header).toBeUndefined();
    }
    expect(trustTokenOf(`a=b; ${TRUST_COOKIE}=${value}; c=d`, TRUST_COOKIE, KC)).toBe(token);

    // The Set-Cookie text.
    const text = trustCookieText(TRUST_COOKIE, value, 2592000);
    expect(text).toBe(
      `__Host-prb_trust=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000`,
    );
    expect(text).not.toContain('Domain');
  });
});
