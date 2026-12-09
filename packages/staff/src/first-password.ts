// The first password of a new staff account (planner decision P6): 20 characters of an alphabet
// of 57 characters with no 0, O, 1, l and I. Each character comes from crypto.randomBytes.
import { randomBytes } from 'node:crypto';

export const FIRST_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; // gitleaks:allow

const LENGTH = 20;
// 228 is 4 times 57. A byte from 228 up is refused, so each character has the same chance.
const BYTE_LIMIT = 228;

export function newFirstPassword(): string {
  let out = '';
  while (out.length < LENGTH) {
    for (const byte of randomBytes(LENGTH)) {
      if (byte < BYTE_LIMIT && out.length < LENGTH) {
        out += FIRST_PASSWORD_ALPHABET.charAt(byte % FIRST_PASSWORD_ALPHABET.length);
      }
    }
  }
  return out;
}
