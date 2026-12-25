// R1-122: the key names of the wait times and of the limit of the day.
import { describe, expect, it } from 'vitest';
import { PURPOSES, otpCooldownKey, otpRecipientDayCounterKey } from '../src/index.js';

const HASH = 'ab'.repeat(32);

describe('the key names of the limits of a recipient', () => {
  it('TC-R1-122-06 password_reset has its own wait time, and each other purpose has the present key', () => {
    for (const purpose of PURPOSES) {
      expect(otpCooldownKey(purpose, HASH), purpose).toBe(
        purpose === 'password_reset'
          ? `otp:cooldown:password_reset:${HASH}`
          : `otp:cooldown:${HASH}`,
      );
    }
  });

  it('TC-R1-122-07 (key) the counter of the day has its own name', () => {
    expect(otpRecipientDayCounterKey(HASH, 20794)).toBe(`otp:rcpt-day:${HASH}:20794`);
  });
});
