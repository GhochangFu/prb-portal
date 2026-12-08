// The solver of a pow challenge, for tests and development. A browser does the same work.
import { parsePayload } from './challenge.js';
import { hasZeroBits, powHash } from './pow.js';

// A nonce (1 to 32 characters of [A-Za-z0-9]) for which SHA-256 of `<challenge>:<nonce>` starts
// with the bits of the challenge payload. Throws for a challenge without 2 parts or with a bad
// payload. It does not check the signature.
export function solveChallenge(challenge: string): string {
  const parts = challenge.split('.');
  const payload = parts.length === 2 ? parsePayload(parts[0] ?? '') : null;
  if (payload === null) throw new Error('invalid_challenge');
  for (let n = 0; ; n += 1) {
    // Base 36: digits and small letters, at most 11 characters.
    const nonce = n.toString(36);
    if (hasZeroBits(powHash(challenge, nonce), payload.bits)) return nonce;
  }
}
