// The Aadhaar check (owner decision 2): 12 digits, the first digit 2 to 9, and the Verhoeff check
// digit at the end.
import { describe, expect, it } from 'vitest';
import { checkAadhaar } from '../src/rules/aadhaar.js';

const AA1 = '234123412346';
const FAILURE = { ok: false, error: 'aadhaar_invalid' };

// A failure has no detail: its JSON has no part of 4 digits of the input.
function expectFailure(input: string): void {
  const result = checkAadhaar(input);
  expect(result).toStrictEqual(FAILURE);
  expect(JSON.stringify(result)).not.toMatch(/[0-9]{4}/);
}

describe('the Aadhaar check', () => {
  it('TC-R1-12-03 accepts a valid number and refuses each other input', () => {
    // (a), (b), (c)
    for (const input of [AA1, '2341 2341 2346', ' 234123412346 ']) {
      expect(checkAadhaar(input)).toStrictEqual({ ok: true, value: AA1 });
    }
    // (d), (e)
    expect(checkAadhaar('987654321012')).toStrictEqual({ ok: true, value: '987654321012' });
    expect(checkAadhaar('456789012341')).toStrictEqual({ ok: true, value: '456789012341' });
    // (f) to (p)
    for (const input of [
      '234123412347',
      '123412341234',
      '23412341234',
      '2341234123460',
      '',
      '   ',
      '2341234I2346',
      '২৩৪১২৩৪১২৩৪৬',
      '2341-2341-2346',
      '2341  2341 2346',
      '234 1234 12346',
    ]) {
      expectFailure(input);
    }
  });

  it('TC-R1-12-03 (q) finds each change of 1 digit', () => {
    let count = 0;
    for (let place = 0; place < AA1.length; place += 1) {
      for (const digit of '0123456789') {
        if (digit === AA1.charAt(place)) continue;
        expectFailure(AA1.slice(0, place) + digit + AA1.slice(place + 1));
        count += 1;
      }
    }
    expect(count).toBe(108);
  });

  it('TC-R1-12-03 (r) finds each swap of 2 adjacent different digits', () => {
    let count = 0;
    for (let place = 0; place + 1 < AA1.length; place += 1) {
      const left = AA1.charAt(place);
      const right = AA1.charAt(place + 1);
      if (left === right) continue;
      expectFailure(AA1.slice(0, place) + right + left + AA1.slice(place + 2));
      count += 1;
    }
    expect(count).toBeGreaterThan(0);
  });
});
