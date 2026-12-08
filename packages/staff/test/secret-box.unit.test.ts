// The encryption of the TOTP secret: AES-256-GCM with STAFF_TOTP_KEY and a new nonce each time.
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptTotpSecret, encryptTotpSecret } from '../src/index.js';

const STORED = /^v1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;

// The stored text with 1 changed byte in the part `index` (1 nonce, 2 ciphertext, 3 tag).
function changeByte(stored: string, index: number): string {
  const parts = stored.split('.');
  const bytes = Buffer.from(parts[index] ?? '', 'base64url');
  bytes[0] = (bytes[0] ?? 0) ^ 0x01;
  parts[index] = bytes.toString('base64url');
  return parts.join('.');
}

function expectUnreadable(action: () => unknown, secrets: string[]): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  const message = (caught as Error).message;
  expect(message).toBe('totp_secret_unreadable');
  for (const secret of secrets) expect(message).not.toContain(secret);
}

describe('the TOTP secret box', () => {
  it('TC-R1-07-09 the TOTP secret is encrypted with a new nonce each time', () => {
    const KA = randomBytes(32);
    const KB = randomBytes(32);
    const secret = 'JBSWY3DPEHPK3PXP'.repeat(2);
    const id = randomUUID();

    const first = encryptTotpSecret(KA, secret, id);
    const second = encryptTotpSecret(KA, secret, id);
    expect(first).toMatch(STORED);
    expect(second).toMatch(STORED);
    expect(first).not.toBe(second);
    expect(first.split('.')[1]).not.toBe(second.split('.')[1]);
    expect(Buffer.from(first.split('.')[1] ?? '', 'base64url')).toHaveLength(12);
    expect(Buffer.from(first.split('.')[3] ?? '', 'base64url')).toHaveLength(16);
    for (const stored of [first, second]) {
      expect(stored).not.toContain(secret);
      expect(stored).not.toContain(Buffer.from(secret).toString('base64url'));
    }

    expect(decryptTotpSecret(KA, first, id)).toBe(secret);
    expect(decryptTotpSecret(KA, second, id)).toBe(secret);

    const keys = [KA.toString('base64'), KB.toString('base64'), secret];
    expectUnreadable(() => decryptTotpSecret(KB, first, id), keys);
    for (const index of [1, 2, 3]) {
      expectUnreadable(() => decryptTotpSecret(KA, changeByte(first, index), id), keys);
    }
    for (const bad of ['', first.slice(1), `v2${first.slice(2)}`, `${first}.x`, 'v1...']) {
      expectUnreadable(() => decryptTotpSecret(KA, bad, id), keys);
    }
    // A key that is not 32 bytes cannot read the text.
    expectUnreadable(() => decryptTotpSecret(KA.subarray(0, 16), first, id), keys);
  });

  it('TC-R1-07-09 [account binding] the stored text of 1 account is not readable for another account', () => {
    const key = randomBytes(32);
    const secret = randomBytes(20).toString('hex');
    const owner = randomUUID();
    const other = randomUUID();
    const stored = encryptTotpSecret(key, secret, owner);
    expect(decryptTotpSecret(key, stored, owner)).toBe(secret);
    expectUnreadable(() => decryptTotpSecret(key, stored, other), [key.toString('base64'), secret]);
  });
});
