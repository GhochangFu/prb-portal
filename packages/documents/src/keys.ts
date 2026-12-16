// The object key of an application PDF (R1-17 lead decision L5): no name, no number, no slot. The
// last part comes from the drive, the application and the source digest (item gate, nit R3): a
// retry after a failed insert writes the same object again, so no orphan object stays.
import { createHash } from 'node:crypto';

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** `documents/<driveCode>/<26 base32 characters of sha256('<driveCode>:<applicationId>:<digest>')>`. */
export function documentKeyOf(
  driveCode: string,
  applicationId: string,
  sourceDigest: string,
): string {
  const hash = createHash('sha256')
    .update(`${driveCode}:${applicationId}:${sourceDigest}`)
    .digest();
  let bits = 0;
  let value = 0;
  let id = '';
  for (const byte of hash) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && id.length < 26) {
      id += BASE32.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
    value &= (1 << bits) - 1;
    if (id.length === 26) break;
  }
  return `documents/${driveCode}/${id}`;
}
