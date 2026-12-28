// The OTP code and its keyed hash (design 16). The code comes only from randomInt of node:crypto,
// except on a test server with TEST_SERVER_OTP_CODE (R1-139).
// The store keeps only the keyed hash: a dump of the store cannot be tested against all codes
// without the key.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { OtpConfig } from '../config.js';
import type { Channel, Purpose } from '../recipient.js';

const CODE_LENGTH = 6;
const CODE_RANGE = 10 ** CODE_LENGTH;
const HASH_BYTES = 32;
const HASH_HEX = /^[0-9a-fA-F]{64}$/;

// A new code: 6 ASCII digits from 1 call of randomInt. Each value is a valid code.
export function generateOtpCode(): string {
  return randomInt(0, CODE_RANGE).toString().padStart(CODE_LENGTH, '0');
}

// The code for 1 purpose: the fixed code of a test server, or a new random code. The staff password
// reset always gets a random code.
export function otpCodeFor(config: Pick<OtpConfig, 'testServerCode'>, purpose: Purpose): string {
  if (config.testServerCode === undefined || purpose === 'staff_password_reset') {
    return generateOtpCode();
  }
  return config.testServerCode;
}

export interface OtpHashInput {
  purpose: Purpose;
  channel: Channel;
  recipient: string; // the normal form
  code: string;
}

// HMAC-SHA256 with the key of otp:<purpose>:<channel>:<recipient>:<code> (32 bytes).
export function otpHash(hmacKey: string, input: OtpHashInput): Buffer {
  const text = `otp:${input.purpose}:${input.channel}:${input.recipient}:${input.code}`;
  return createHmac('sha256', hmacKey).update(text).digest();
}

// Compares a stored hash (hex) with a candidate hash in constant time. A stored text that is not
// 64 hex characters, or a candidate that is not 32 bytes, gives false.
export function otpHashMatches(storedHex: string, candidate: Buffer): boolean {
  if (!HASH_HEX.test(storedHex) || candidate.length !== HASH_BYTES) return false;
  return timingSafeEqual(Buffer.from(storedHex, 'hex'), candidate);
}
