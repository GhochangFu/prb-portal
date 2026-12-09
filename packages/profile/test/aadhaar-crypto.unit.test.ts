// The Aadhaar encryption (owner decision 2): AES-256-GCM with a new IV for each value, the key ID
// with the ciphertext, and the account ID and the key ID in the additional data.
import { randomBytes, randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  AADHAAR_CIPHERTEXT_BYTES,
  AadhaarCryptoError,
  createAadhaarKeyRing,
  decryptAadhaar,
  encryptAadhaar,
} from '../src/index.js';
import type { AadhaarCipherText } from '../src/index.js';

const AA1 = '234123412346';
const AA2 = '987654321012';
// The UUIDs of the 2 accounts.
const u1 = randomUUID();
const u2 = randomUUID();

// Each part of 8 characters of each text.
function partsOf(texts: readonly string[]): string[] {
  const parts: string[] = [];
  for (const text of texts) {
    for (let start = 0; start + 8 <= text.length; start += 1)
      parts.push(text.slice(start, start + 8));
  }
  return parts;
}

// The error of fn. It is an AadhaarCryptoError with the code; its message is the code, it has no
// cause, and its texts have no secret part.
function expectCryptoError(
  fn: () => unknown,
  code: AadhaarCryptoError['code'],
  secrets: readonly string[],
  name: string,
): void {
  let error: unknown = null;
  try {
    fn();
  } catch (e) {
    error = e;
  }
  expect(error, name).toBeInstanceOf(AadhaarCryptoError);
  if (!(error instanceof AadhaarCryptoError)) return;
  expect(error.code, name).toBe(code);
  expect(error.message, name).toBe(code);
  expect(error.cause, name).toBeUndefined();
  const text = String(error) + inspect(error, { depth: 5 }) + JSON.stringify(error);
  expect(
    partsOf(secrets).filter((part) => text.includes(part)),
    name,
  ).toEqual([]);
  for (const group of ['2341', '2346']) expect(text, name).not.toContain(group);
}

function keys(...ids: string[]): Map<string, Buffer> {
  return new Map(ids.map((id) => [id, randomBytes(32)]));
}

describe('the Aadhaar encryption', () => {
  it('TC-R1-12-04 encrypts to 40 bytes with a new IV', () => {
    const ring = createAadhaarKeyRing(keys('k1', 'k2'), 'k2');
    const first = encryptAadhaar(ring, u1, AA1);
    const second = encryptAadhaar(ring, u1, AA1);
    expect(AADHAAR_CIPHERTEXT_BYTES).toBe(40);
    for (const result of [first, second]) {
      expect(result.keyId).toBe('k2');
      expect(result.bytes.length).toBe(40);
      expect(result.bytes.includes(Buffer.from(AA1))).toBe(false);
      expect(decryptAadhaar(ring, u1, result)).toBe(AA1);
    }
    expect(first.bytes.equals(second.bytes)).toBe(false);
  });

  it('TC-R1-12-04 (length) refuses a value that is not 12 digits', () => {
    const ring = createAadhaarKeyRing(keys('k1', 'k2'), 'k2');
    const values = [
      '',
      '23412341234',
      '2341234123460',
      '2341 2341 2346',
      '23412341234a',
      ' 234123412346',
      '२३४१२३४१२३४६',
    ];
    for (const value of values) {
      expectCryptoError(
        () => encryptAadhaar(ring, u1, value),
        'aadhaar_plain_invalid',
        [value],
        JSON.stringify(value),
      );
    }
  });

  it('TC-R1-12-05 refuses changed bytes, another account and another key', () => {
    const material = keys('k1', 'k2');
    const ring = createAadhaarKeyRing(material, 'k2');
    const X = encryptAadhaar(ring, u1, AA1);
    const secrets = [
      ...[...material.values()].flatMap((key) => [key.toString('base64'), key.toString('hex')]),
      X.bytes.toString('base64'),
      X.bytes.toString('hex'),
    ];
    // (a) 1 bit changed in byte 0, 20 and 39.
    for (const index of [0, 20, 39]) {
      const bytes = Buffer.from(X.bytes);
      bytes[index] = (bytes[index] ?? 0) ^ 0x01;
      expectCryptoError(
        () => decryptAadhaar(ring, u1, { keyId: 'k2', bytes }),
        'aadhaar_decrypt_failed',
        secrets,
        `(a) byte ${index}`,
      );
    }
    // (b) another account, (c) another key ID of the ring, (e) the first 39 bytes.
    const failures: [string, string, AadhaarCipherText][] = [
      ['(b)', u2, X],
      ['(c)', u1, { keyId: 'k1', bytes: X.bytes }],
      ['(e)', u1, { keyId: 'k2', bytes: X.bytes.subarray(0, 39) }],
    ];
    for (const [name, account, stored] of failures) {
      expectCryptoError(
        () => decryptAadhaar(ring, account, stored),
        'aadhaar_decrypt_failed',
        secrets,
        name,
      );
    }
    // (d) a key ID that is not in the ring.
    expectCryptoError(
      () => decryptAadhaar(ring, u1, { keyId: 'k3', bytes: X.bytes }),
      'aadhaar_key_unknown',
      secrets,
      '(d)',
    );
    // X is not changed by the tests.
    expect(decryptAadhaar(ring, u1, X)).toBe(AA1);
  });

  it('TC-R1-12-06 an old key ID decrypts after a key change', () => {
    const material = keys('k1', 'k2');
    const k1 = new Map([...material].filter(([id]) => id === 'k1'));
    const k2 = new Map([...material].filter(([id]) => id === 'k2'));
    const R1 = createAadhaarKeyRing(k1, 'k1');
    const R2 = createAadhaarKeyRing(material, 'k2');
    const R3 = createAadhaarKeyRing(k2, 'k2');

    const X1 = encryptAadhaar(R1, u1, AA1);
    expect(X1.keyId).toBe('k1');
    expect(decryptAadhaar(R2, u1, X1)).toBe(AA1);
    const X2 = encryptAadhaar(R2, u1, AA2);
    expect(X2.keyId).toBe('k2');
    expectCryptoError(() => decryptAadhaar(R3, u1, X1), 'aadhaar_key_unknown', [], 'R3 X1');
    expect(decryptAadhaar(R3, u1, X2)).toBe(AA2);
  });
});
