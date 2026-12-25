// R1-122: the key names of the wait times and of the limit of the day.
import { describe, expect, it } from 'vitest';
import {
  PURPOSES,
  indianDay,
  otpCooldownKey,
  otpRecipientCounterKey,
  otpRecipientDayCounterKey,
} from '../src/index.js';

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

  it('TC-R1-122-20 (keys) the 2 resets have their own counters, and each other purpose has the shared ones', () => {
    for (const purpose of PURPOSES) {
      const own = purpose === 'password_reset' || purpose === 'staff_password_reset';
      const group = own ? `${purpose}:` : '';
      expect(otpRecipientCounterKey(purpose, HASH, 7), purpose).toBe(`otp:rcpt:${group}${HASH}:7`);
      expect(otpRecipientDayCounterKey(purpose, HASH, 20794), purpose).toBe(
        `otp:rcpt-day:${group}${HASH}:20794`,
      );
    }
  });

  it('TC-R1-122-07 (day) a day is from 00:00 IST to 00:00 IST', () => {
    const end = Date.parse('2026-12-07T18:30:00.000Z');
    const first = indianDay(new Date(end - 86_400_000));
    expect(first.endMs).toBe(end);
    expect(indianDay(new Date(end - 1))).toEqual(first);
    expect(indianDay(new Date(end))).toEqual({
      number: first.number + 1,
      endMs: end + 86_400_000,
    });
  });
});
