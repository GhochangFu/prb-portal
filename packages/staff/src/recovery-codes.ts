// The recovery codes of the second factor: 10 codes of 12 characters of Crockford base32 in the
// form XXXX-XXXX-XXXX. The database keeps only a keyed hash of each code (planner decision P5).
import { createHmac, hkdfSync, randomBytes } from 'node:crypto';

export const RECOVERY_CODE_COUNT = 10;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 12;
const GROUP_LENGTH = 4;
const NORMAL_PATTERN = /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{12}$/;
const KEY_INFO = 'prb-staff/recovery-code/v1';
const KEY_BYTES = 32;

// 1 code: 12 characters, each from 1 random byte. 256 is 8 times 32, so each character has the
// same chance.
function newRecoveryCode(): string {
  const chars = Array.from(randomBytes(CODE_LENGTH), (byte) => CROCKFORD.charAt(byte & 31));
  const groups: string[] = [];
  for (let start = 0; start < CODE_LENGTH; start += GROUP_LENGTH) {
    groups.push(chars.slice(start, start + GROUP_LENGTH).join(''));
  }
  return groups.join('-');
}

// 10 different codes.
export function newRecoveryCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < RECOVERY_CODE_COUNT) codes.add(newRecoveryCode());
  return [...codes];
}

// Upper case, without '-' and white space; I and L become 1, O becomes 0. undefined when the
// result is not 12 characters of the Crockford alphabet.
export function normalizeRecoveryCode(input: string): string | undefined {
  const normal = input.replace(/[\s-]/g, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0');
  return NORMAL_PATTERN.test(normal) ? normal : undefined;
}

// The HMAC key of the recovery codes, derived from STAFF_TOTP_KEY.
export function recoveryCodeKey(totpKey: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', totpKey, '', KEY_INFO, KEY_BYTES));
}

// The stored hash: lower-case hex HMAC-SHA-256 of '<accountId>:<normal code>'. Thus a code of
// another account never matches.
export function recoveryCodeHash(key: Buffer, accountId: string, normalCode: string): string {
  return createHmac('sha256', key).update(`${accountId}:${normalCode}`).digest('hex');
}
