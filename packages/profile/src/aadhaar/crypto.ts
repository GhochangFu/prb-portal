// The Aadhaar encryption (owner decision 2): AES-256-GCM with a new IV of 12 bytes for each value
// and a tag of 16 bytes. The stored bytes are IV + ciphertext + tag. The additional data binds the
// ciphertext to the account and to the key ID: a ciphertext copied to another account or another
// key ID does not decrypt.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { AadhaarKeyRing } from './key-ring.js';
import { ringKey } from './key-ring.js';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const PLAIN_BYTES = 12;
export const AADHAAR_CIPHERTEXT_BYTES = IV_BYTES + PLAIN_BYTES + TAG_BYTES;
// The value to encrypt: exactly 12 ASCII digits (the output of checkAadhaar).
const PLAIN_FORM = /^[0-9]{12}$/;

// bytes: IV 12 + ciphertext 12 + tag 16 = 40.
export interface AadhaarCipherText {
  keyId: string;
  bytes: Buffer;
}

export type AadhaarCryptoErrorCode =
  'aadhaar_decrypt_failed' | 'aadhaar_key_unknown' | 'aadhaar_plain_invalid';

// The message is the code. The error has no cause: a cause could hold a key or a value.
export class AadhaarCryptoError extends Error {
  readonly code: AadhaarCryptoErrorCode;

  constructor(code: AadhaarCryptoErrorCode) {
    super(code);
    this.name = 'AadhaarCryptoError';
    this.code = code;
  }
}

function additionalData(accountId: string, keyId: string): Buffer {
  return Buffer.from(`aadhaar:v1:${accountId}:${keyId}`, 'utf8');
}

// Encrypts the 12 digits of aadhaar for the account with the active key of the ring. A value that
// is not exactly 12 ASCII digits gives aadhaar_plain_invalid: its ciphertext would not have 40
// bytes, and decryptAadhaar would always refuse it.
export function encryptAadhaar(
  ring: AadhaarKeyRing,
  accountId: string,
  aadhaar: string,
): AadhaarCipherText {
  if (!PLAIN_FORM.test(aadhaar)) throw new AadhaarCryptoError('aadhaar_plain_invalid');
  const keyId = ring.activeKeyId;
  const key = ringKey(ring, keyId);
  if (key === undefined) throw new AadhaarCryptoError('aadhaar_key_unknown');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(additionalData(accountId, keyId));
  const body = Buffer.concat([cipher.update(aadhaar, 'utf8'), cipher.final()]);
  return { keyId, bytes: Buffer.concat([iv, body, cipher.getAuthTag()]) };
}

// Decrypts a stored value of the account. A key ID that is not in the ring gives
// aadhaar_key_unknown. Each other failure (changed bytes, wrong length, other account, other key)
// gives aadhaar_decrypt_failed.
export function decryptAadhaar(
  ring: AadhaarKeyRing,
  accountId: string,
  stored: AadhaarCipherText,
): string {
  const key = ringKey(ring, stored.keyId);
  if (key === undefined) throw new AadhaarCryptoError('aadhaar_key_unknown');
  const bytes = stored.bytes;
  if (bytes.length !== AADHAAR_CIPHERTEXT_BYTES) {
    throw new AadhaarCryptoError('aadhaar_decrypt_failed');
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, key, bytes.subarray(0, IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(additionalData(accountId, stored.keyId));
    decipher.setAuthTag(bytes.subarray(IV_BYTES + PLAIN_BYTES));
    const plain = Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES, IV_BYTES + PLAIN_BYTES)),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    // The error of node:crypto is not kept: only the fixed code goes out.
    throw new AadhaarCryptoError('aadhaar_decrypt_failed');
  }
}
