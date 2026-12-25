// R1-104 (owner answer Q7 of 2026-12-25): the times and the limits in the help and policy texts come
// from the settings of the server, with the names, the limits and the defaults of the API.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSiteSettings } from '@prb/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDuration } from '../lib/account-format.js';
import { type TextSettings, textSettings } from '../lib/portal-env.js';
import { textValues } from '../lib/text-values.js';

const NOTIFY = 'packages/notify/src/config.ts';
const API = 'apps/api/src/config.ts';

/** The setting, the file with its limits in the services, and its name in the portal. */
const SETTINGS = [
  ['OTP_TTL_SECONDS', NOTIFY, 'otpTtlSeconds'],
  ['OTP_RESEND_COOLDOWN_SECONDS', NOTIFY, 'otpResendCooldownSeconds'],
  ['OTP_RECIPIENT_LIMIT', NOTIFY, 'otpRecipientLimit'],
  ['OTP_RECIPIENT_WINDOW_SECONDS', NOTIFY, 'otpRecipientWindowSeconds'],
  // TC-R1-122-18
  ['OTP_RECIPIENT_DAY_LIMIT', NOTIFY, 'otpRecipientDayLimit'],
  ['SESSION_IDLE_SECONDS', API, 'sessionIdleSeconds'],
  ['SESSION_ABSOLUTE_SECONDS', API, 'sessionAbsoluteSeconds'],
  ['LOGIN_TRUST_SECONDS', API, 'loginTrustSeconds'],
] as const satisfies readonly (readonly [string, string, keyof TextSettings])[];

function source(file: string): string {
  return readFileSync(fileURLToPath(new URL(`../../../${file}`, import.meta.url)), 'utf8');
}

/** The 3 values of wholeNumber() of a setting: the lowest, the highest and the default. */
function limitsOf(name: string, file: string): [number, number, number] {
  const [, after = ''] = source(file).split(`  ${name}: wholeNumber(`);
  const values = (after.split(')', 1)[0] ?? '').split(',').map(Number);
  expect(values, name).toHaveLength(3);
  for (const value of values) expect(Number.isSafeInteger(value), name).toBe(true);
  return values as [number, number, number];
}

/** The largest number of digits that wholeNumber() of a file takes. */
function digitsOf(file: string): number {
  const [, after = ''] = source(file).split('.regex(/^[0-9]{1,');
  return Number(after.split('}', 1)[0]);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the settings of the texts', () => {
  it.each(SETTINGS)(
    'TC-R1-104-48 %s has the limits and the default of the API',
    (name, file, key) => {
      const [min, max, fallback] = limitsOf(name, file);
      vi.stubEnv(name, undefined);
      expect(textSettings()[key]).toBe(fallback);
      const digits = digitsOf(file);
      for (const good of [min, max]) {
        vi.stubEnv(name, String(good));
        expect(textSettings()[key]).toBe(good);
        vi.stubEnv(name, String(good).padStart(digits, '0'));
        expect(textSettings()[key]).toBe(good);
      }
      const reason = `${name} must be a whole number from ${String(min)} to ${String(max)}`;
      for (const bad of [
        ...[String(min - 1), String(max + 1), '', '1e3', `${String(min)} `, `-${String(min)}`],
        ...[`${String(min)}.5`, String(min).padStart(digits + 1, '0')],
      ]) {
        vi.stubEnv(name, bad);
        expect(() => textSettings(), JSON.stringify(bad)).toThrow(new Error(reason));
      }
    },
  );

  it('TC-R1-104-49 a time is exact, in words that a person can read', () => {
    for (const [seconds, en, bn] of [
      [1, '1 second', '১ সেকেন্ড'],
      [60, '1 minute', '১ মিনিট'],
      [61, '1 minute 1 second', '১ মিনিট ১ সেকেন্ড'],
      [90, '1 minute 30 seconds', '১ মিনিট ৩০ সেকেন্ড'],
      [600, '10 minutes', '১০ মিনিট'],
      [3600, '1 hour', '১ ঘণ্টা'],
      [5400, '1 hour 30 minutes', '১ ঘণ্টা ৩০ মিনিট'],
      [86400, '24 hours', '২৪ ঘণ্টা'],
      [90061, '25 hours 1 minute 1 second', '২৫ ঘণ্টা ১ মিনিট ১ সেকেন্ড'],
      [172800, '2 days', '২ দিন'],
      [2592000, '30 days', '৩০ দিন'],
      [2592060, '30 days 1 minute', '৩০ দিন ১ মিনিট'],
    ] as const) {
      expect(formatDuration('en', seconds)).toBe(en);
      expect(formatDuration('bn', seconds)).toBe(bn);
    }
  });

  it('TC-R1-104-49 the number of the codes has a singular and a plural', () => {
    const board = loadSiteSettings();
    const limit = (otpRecipientLimit: number, lang: 'en' | 'bn'): string =>
      textValues(board, { ...textSettings(), otpRecipientLimit }, lang).codeLimit;
    expect(limit(1, 'en')).toBe('1 code');
    expect(limit(5, 'en')).toBe('5 codes');
    expect(limit(1, 'bn')).toBe('১টি কোড');
    expect(limit(5, 'bn')).toBe('৫টি কোড');
    // TC-R1-122-18
    const day = { ...textSettings(), otpRecipientDayLimit: 15 };
    expect(textValues(board, day, 'en').codeDayLimit).toBe('15 codes');
    expect(textValues(board, day, 'bn').codeDayLimit).toBe('১৫টি কোড');
  });
});
