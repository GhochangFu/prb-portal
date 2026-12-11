// Random IDs and storage keys: 128 random bits as 26 characters of base32 (a-z, 2-7).
import { randomBytes } from 'node:crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

function base32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31);
  return out;
}

export function newUploadId(): string {
  return base32(randomBytes(16));
}

export function newObjectKey(driveCode: string): string {
  return `files/${driveCode}/${newUploadId()}`;
}

export function newPrintKey(driveCode: string): string {
  return `print/${driveCode}/${newUploadId()}`;
}
