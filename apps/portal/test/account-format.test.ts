import { describe, expect, it } from 'vitest';
import { accountErrorMessage } from '../components/account/messages.js';
import { formatCountdown, formatWait, maskEmail, maskMobile } from '../lib/account-format.js';

describe('the formats of the account screens', () => {
  it('TC-R1-44-03 formatWait gives the wait in words', () => {
    const en: [string, string][] = [
      ['1', '1 second'],
      ['45', '45 seconds'],
      ['59', '59 seconds'],
      ['60', '1 minute'],
      ['61', '2 minutes'],
      ['900', '15 minutes'],
      ['3540', '59 minutes'],
      ['3600', '1 hour'],
      ['3601', '1 hour 1 minute'],
      ['5400', '1 hour 30 minutes'],
    ];
    for (const [value, text] of en) expect(formatWait('en', value), value).toBe(text);
    expect(formatWait('en', 900)).toBe('15 minutes');
    for (const value of ['0', '-5', 'abc', '1.5', '', null, undefined, 0, -5, 1.5]) {
      expect(formatWait('en', value), String(value)).toBeNull();
      expect(formatWait('bn', value), String(value)).toBeNull();
    }
    const bn: [string, string][] = [
      ['1', '১ সেকেন্ড'],
      ['45', '৪৫ সেকেন্ড'],
      ['59', '৫৯ সেকেন্ড'],
      ['60', '১ মিনিট'],
      ['61', '২ মিনিট'],
      ['900', '১৫ মিনিট'],
      ['3540', '৫৯ মিনিট'],
      ['3600', '১ ঘণ্টা'],
      ['3601', '১ ঘণ্টা ১ মিনিট'],
      ['5400', '১ ঘণ্টা ৩০ মিনিট'],
    ];
    for (const [value, text] of bn) expect(formatWait('bn', value), value).toBe(text);
    expect(formatWait('bn', '900')).toContain('১৫');
  });

  it('TC-R1-44-03 a message with no time says Try again later', () => {
    const failure = {
      ok: false,
      kind: 'code',
      status: 429,
      code: 'too_many_requests',
      retryAfter: 'abc',
    } as const;
    expect(accountErrorMessage('en', 'login', failure)).toBe(
      'Too many wrong tries. Try again later.',
    );
    expect(accountErrorMessage('en', 'otpRequest', failure)).toBe(
      'You asked for too many codes. Try again later.',
    );
    expect(accountErrorMessage('en', 'otpVerifySms', failure)).toBe(
      'Too many tries. Try again later.',
    );
  });

  it('TC-R1-44-04 formatCountdown gives m:ss', () => {
    const seconds = [60, 59, 42, 10, 9, 1, 0, 61, 600];
    expect(seconds.map((s) => formatCountdown('en', s))).toEqual([
      '1:00',
      '0:59',
      '0:42',
      '0:10',
      '0:09',
      '0:01',
      '0:00',
      '1:01',
      '10:00',
    ]);
    expect(seconds.map((s) => formatCountdown('bn', s))).toEqual([
      '১:০০',
      '০:৫৯',
      '০:৪২',
      '০:১০',
      '০:০৯',
      '০:০১',
      '০:০০',
      '১:০১',
      '১০:০০',
    ]);
  });

  it('TC-R1-122-12 formatCountdown shows the hours from 1 hour', () => {
    const seconds = [3599, 3600, 50_399, 86_400];
    expect(seconds.map((s) => formatCountdown('en', s))).toEqual([
      '59:59',
      '1:00:00',
      '13:59:59',
      '24:00:00',
    ]);
    expect(formatCountdown('bn', 50_399)).toBe('১৩:৫৯:৫৯');
  });

  it('R1-44 masks', () => {
    expect(maskMobile('9876500011')).toBe('+91 98XXXXX011');
    expect(maskEmail('riya.das@example.test')).toBe('ri***@example.test');
    expect(maskEmail("o'brien@example.test")).toBe("o'***@example.test");
    expect(maskEmail('a@example.test')).toBe('a***@example.test');
  });
});
