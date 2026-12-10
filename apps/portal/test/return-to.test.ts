import { describe, expect, it } from 'vitest';
import { safeReturnTo } from '../lib/return-to.js';

describe('the safe return path of the log-in page', () => {
  it('TC-R1-44-05 safeReturnTo accepts only a safe path of this site', () => {
    for (const value of ['/profile', '/bn/profile', '/account/change-mobile', '/profile?tab=2']) {
      expect(safeReturnTo(value, 'en'), value).toBe(value);
    }
    const refused: (string | string[] | null | undefined)[] = [
      'https://evil.example/',
      '//evil.example/x',
      '/\\evil.example',
      '/%2F%2Fevil.example',
      '\\\\evil.example',
      'javascript:alert(1)',
      '/profile%0d%0aSet-Cookie:%20x=1',
      'profile',
      '',
      null,
      undefined,
      ['/profile', '/x'],
      '/log-in',
      '/log-out',
      '/sign-up',
      '/reset-password',
      '/bn/log-in?returnTo=%2Fprofile',
      `/${'a'.repeat(2048)}`,
    ];
    for (const value of refused) expect(safeReturnTo(value, 'en'), String(value)).toBe('/profile');
    expect(safeReturnTo('https://evil.example/', 'bn')).toBe('/bn/profile');

    const all = ['/profile', '/bn/profile', '/account/change-mobile', '/profile?tab=2', ...refused];
    for (const value of all) {
      for (const lang of ['en', 'bn'] as const) {
        const result = safeReturnTo(value, lang);
        expect(result.startsWith('//'), result).toBe(false);
        expect(result.startsWith('/\\'), result).toBe(false);
        const slash = result.indexOf('/');
        expect(result.slice(0, slash < 0 ? result.length : slash), result).not.toContain(':');
        expect(
          Array.from(result).some((char) => (char.codePointAt(0) ?? 0) < 0x20),
          result,
        ).toBe(false);
        const path = result.startsWith('/bn/') ? result.slice('/bn'.length) : result;
        for (const page of ['/log-in', '/log-out', '/sign-up', '/reset-password']) {
          expect(path.startsWith(page), result).toBe(false);
        }
      }
    }
  });
});
