// The masks of the helpdesk result list (R1-25, owner Q2).
import { describe, expect, it } from 'vitest';
import { maskEmail, maskMobile } from '../src/helpdesk/mask.js';

describe('TC-R1-25-08 (api) maskMobile and maskEmail', () => {
  it.each([
    ['9876543210', '98XXXXX210'],
    ['6000000000', '60XXXXX000'],
  ])('maskMobile(%s) is %s', (mobile, expected) => {
    expect(maskMobile(mobile)).toBe(expected);
  });

  it.each([
    ['ananya.mondal@example.com', 'an***@example.com'],
    ['ab@x.in', 'ab***@x.in'],
    ['a@x.in', 'a***@x.in'],
    ['abc@x.in', 'ab***@x.in'],
    ['রহিম@example.com', 'রহ***@example.com'],
  ])('maskEmail(%s) is %s', (email, expected) => {
    expect(maskEmail(email)).toBe(expected);
  });

  it('TC-R1-25-08 (api) no masked mobile has more than 5 digits in clear', () => {
    for (const mobile of ['9876543210', '6000000000']) {
      expect(maskMobile(mobile).replace(/\D/g, '').length).toBeLessThanOrEqual(5);
    }
  });
});
