import { describe, expect, it } from 'vitest';
import { readReturnTo, RETURN_TO_MAX } from '../lib/return-to.js';

describe('returnTo of the sign-in', () => {
  it('TC-R1-24-73 a console path stays', () => {
    expect(readReturnTo('/dashboard?drive=wbpc26')).toBe('/dashboard?drive=wbpc26');
  });

  it.each([
    'https://evil.example/',
    '//evil.example',
    '/\\evil.example',
    'javascript:alert(1)',
    '',
    '/sign-out',
    '/sign-out?x=1',
    '/sign-in',
    '/sign-in/code?x=1',
    '/view/no-access',
    null,
    undefined,
  ])('TC-R1-24-73 %j gives /', (value) => {
    expect(readReturnTo(value)).toBe('/');
  });

  it('TC-R1-24-73 a path of 2049 characters gives /', () => {
    expect(RETURN_TO_MAX).toBe(2048);
    const long = '/dashboard?drive=' + 'a'.repeat(2049 - 17);
    expect(long).toHaveLength(2049);
    expect(readReturnTo(long)).toBe('/');
    expect(readReturnTo(long.slice(0, 2048))).toBe(long.slice(0, 2048));
  });
});
