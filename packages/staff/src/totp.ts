// RFC 6238 TOTP with HMAC-SHA-1, 6 digits and a step of 30 s, with node:crypto only (no TOTP
// library). The secret is 20 random bytes, shown as base32 (RFC 4648). No code is fixed: each
// code comes from the secret of the account and the clock.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOTP_ISSUER = 'WBPRB Console';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const SECRET_BYTES = 20;
const STEP_MS = 30_000;
const DIGITS = 6;
const MODULO = 10 ** DIGITS;
const CODE_PATTERN = /^[0-9]{6}$/;
const BASE32_PATTERN = /^[A-Z2-7]+$/;
// A base32 text with no '=' never has a length of 1, 3 or 6 modulo 8.
const BAD_LENGTHS = new Set([1, 3, 6]);

// RFC 4648 base32, A-Z2-7, with no '='.
export function base32Encode(bytes: Buffer): string {
  let out = '';
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31);
  return out;
}

// The bytes of a base32 text. Throws Error('totp_secret_invalid') for a text that is empty, has
// a character out of A-Z2-7 (also '=' and lower case) or has a bad length.
export function base32Decode(text: string): Buffer {
  if (!BASE32_PATTERN.test(text) || BAD_LENGTHS.has(text.length % 8)) {
    throw new Error('totp_secret_invalid');
  }
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of text) {
    value = ((value << 5) | ALPHABET.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// A new secret: base32 of 20 bytes of crypto.randomBytes (32 characters).
export function newTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

export function totpStepOf(nowMs: number): number {
  return Math.floor(nowMs / STEP_MS);
}

// The code of a step: 6 digits with the leading zeros (RFC 4226 dynamic truncation).
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % MODULO).padStart(DIGITS, '0');
}

// The step of s-1, s, s+1 (s = totpStepOf(nowMs)) whose code is the given code, or undefined. It
// makes the 3 codes and compares each with timingSafeEqual; no early return in the compare.
export function matchTotpStep(secret: string, code: string, nowMs: number): number | undefined {
  if (!CODE_PATTERN.test(code)) return undefined;
  const given = Buffer.from(code, 'ascii');
  const now = totpStepOf(nowMs);
  let match: number | undefined;
  for (const step of [now - 1, now, now + 1]) {
    if (step < 0) continue;
    const same = timingSafeEqual(Buffer.from(totpCode(secret, step), 'ascii'), given);
    if (same && match === undefined) match = step;
  }
  return match;
}

// The URI for the authenticator app (the QR code of the console).
export function otpauthUri(email: string, secret: string): string {
  const issuer = encodeURIComponent(TOTP_ISSUER);
  const label = `${issuer}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}
