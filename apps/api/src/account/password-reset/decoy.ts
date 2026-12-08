// The decoy mobile number of the password reset (Review Focus 5): a registration number with no
// account gets a mobile number of the valid form, so its OTP request and its verify give the same
// answers and the same cooldown as for an account. The same registration number always gets the
// same number. The decoy service sends no message to it.
import { createHmac } from 'node:crypto';

// 9 digits after the first digit 6.
const DECOY_RANGE = 1_000_000_000n;
const DECOY_DIGITS = 9;

// A mobile number of the valid form for a registration number with no account: '6' and 9 digits
// from the HMAC-SHA256 with the key of 'reset-decoy:<registration number>' (the first 8 bytes as
// a number, modulo 10^9, with zeros in front).
export function decoyMobile(hmacKey: string, registrationNo: string): string {
  const digest = createHmac('sha256', hmacKey).update(`reset-decoy:${registrationNo}`).digest();
  const value = digest.readBigUInt64BE(0) % DECOY_RANGE;
  return `6${value.toString().padStart(DECOY_DIGITS, '0')}`;
}
