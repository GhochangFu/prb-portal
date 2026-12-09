// The reader of the stored Aadhaar number of 1 request (R1-12, owner answer Q11 B). A stored number
// that does not decrypt (its key ID is not in the key ring, or the bytes or the row are not the
// bytes of the encryption) is "unreadable": the request goes on, the view shows the flag
// { unreadable: true }, and the reader writes 1 log line aadhaar_decrypt_failed with the account
// ID, the stored key ID and the request ID only (no error field, no value, no message of the
// error).
import {
  AadhaarCryptoError,
  decryptAadhaar,
  type AadhaarCipherText,
  type AadhaarKeyRing,
  type AadhaarView,
} from '@prb/profile';
import type { Logger } from 'pino';

export type StoredAadhaar =
  { state: 'none' } | { state: 'readable'; number: string } | { state: 'unreadable' };

// 1 reader for each request. read() decrypts the stored value with decryptAadhaar. An
// AadhaarCryptoError gives { state: 'unreadable' } and 1 log line (level error). The reader writes
// this line at most 1 time. It keeps the result for the same key ID and bytes, so a second read
// of the same value does not decrypt again. Each other error goes to the caller.
export class AadhaarReader {
  private last: { stored: AadhaarCipherText; result: StoredAadhaar } | undefined;
  private logged = false;

  constructor(
    private readonly ring: AadhaarKeyRing,
    private readonly logger: Logger,
    private readonly requestId: string | null, // requestIdOf of the request
    private readonly accountId: string,
  ) {}

  read(stored: AadhaarCipherText | null): StoredAadhaar {
    if (stored === null) return { state: 'none' };
    const { last } = this;
    if (last?.stored.keyId === stored.keyId && last.stored.bytes.equals(stored.bytes)) {
      return last.result;
    }
    let result: StoredAadhaar;
    try {
      result = { state: 'readable', number: decryptAadhaar(this.ring, this.accountId, stored) };
    } catch (error) {
      if (!(error instanceof AadhaarCryptoError)) throw error;
      result = { state: 'unreadable' };
      if (!this.logged) {
        this.logged = true;
        this.logger.error(
          {
            event: 'aadhaar_decrypt_failed',
            accountId: this.accountId,
            keyId: stored.keyId,
            requestId: this.requestId,
          },
          'aadhaar decrypt failed',
        );
      }
    }
    this.last = { stored: { keyId: stored.keyId, bytes: Buffer.from(stored.bytes) }, result };
    return result;
  }
}

// none: null. readable: { last4: number.slice(-4) }. unreadable: { unreadable: true }.
export function aadhaarViewOf(stored: StoredAadhaar): AadhaarView | null {
  switch (stored.state) {
    case 'none':
      return null;
    case 'readable':
      return { last4: stored.number.slice(-4) };
    case 'unreadable':
      return { unreadable: true };
  }
}
