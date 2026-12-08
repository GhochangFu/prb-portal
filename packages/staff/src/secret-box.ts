// The encryption of a TOTP secret with STAFF_TOTP_KEY: AES-256-GCM with a random nonce of 12
// bytes for each call. The stored text is
// 'v1.' + base64url(nonce) + '.' + base64url(ciphertext) + '.' + base64url(tag).
// The mark 'v1' lets a later item add a key ID and a new encryption (owner question Q7).
// The associated data is 'prb-staff/totp/v1:' + the account ID: a stored text that is copied to
// another account cannot be read there.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const PART = /^[A-Za-z0-9_-]+$/;

function aadOf(accountId: string): Buffer {
  return Buffer.from(`prb-staff/totp/v1:${accountId}`, 'utf8');
}

export function encryptTotpSecret(key: Buffer, secret: string, accountId: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aadOf(accountId));
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, nonce, ciphertext, tag]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.');
}

// The secret. Throws Error('totp_secret_unreadable') for a wrong key, another account ID, a
// changed text or a bad form. The message is the code only: it has no key, no secret and no stored text.
export function decryptTotpSecret(key: Buffer, stored: string, accountId: string): string {
  try {
    const [version, nonce, ciphertext, tag, ...rest] = stored.split('.');
    if (
      version !== VERSION ||
      rest.length > 0 ||
      nonce === undefined ||
      ciphertext === undefined ||
      tag === undefined ||
      ![nonce, ciphertext, tag].every((part) => PART.test(part))
    ) {
      throw new Error('bad form');
    }
    const nonceBytes = Buffer.from(nonce, 'base64url');
    const tagBytes = Buffer.from(tag, 'base64url');
    if (nonceBytes.length !== NONCE_BYTES || tagBytes.length !== TAG_BYTES) {
      throw new Error('bad form');
    }
    const decipher = createDecipheriv(ALGORITHM, key, nonceBytes, { authTagLength: TAG_BYTES });
    decipher.setAAD(aadOf(accountId));
    decipher.setAuthTag(tagBytes);
    const plain = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    // The cause can hold a part of the stored text: it is not kept.
    throw new Error('totp_secret_unreadable');
  }
}
