// The pow adapter: a proof of work. The client finds a nonce for which SHA-256 of
// `<challenge>:<nonce>` starts with the number of zero bits of the challenge. The signature is
// the HMAC-SHA256 with the HMAC key of the settings of `bot-check:v1:<payload>`.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import { createChallengeAdapter } from './challenge.js';
import type { BotCheckAdapter } from './challenge.js';

// SHA-256 of `<challenge>:<nonce>`.
export function powHash(challenge: string, nonce: string): Buffer {
  return createHash('sha256').update(`${challenge}:${nonce}`).digest();
}

// True when the hash starts with the number of zero bits.
export function hasZeroBits(hash: Buffer, bits: number): boolean {
  const fullBytes = Math.floor(bits / 8);
  for (let i = 0; i < fullBytes; i += 1) {
    if (hash[i] !== 0) return false;
  }
  const rest = bits % 8;
  return rest === 0 || (hash[fullBytes] ?? 0xff) >> (8 - rest) === 0;
}

export function createPowAdapter(deps: {
  redis: Redis;
  hmacKey: string;
  difficultyBits: number;
  challengeTtlSeconds: number;
  now?: () => Date;
}): BotCheckAdapter {
  const { hmacKey } = deps;
  const sign = (payload: string): string =>
    createHmac('sha256', hmacKey).update(`bot-check:v1:${payload}`).digest('base64url');
  return createChallengeAdapter({
    redis: deps.redis,
    markKey: hmacKey,
    difficultyBits: deps.difficultyBits,
    challengeTtlSeconds: deps.challengeTtlSeconds,
    now: deps.now ?? (() => new Date()),
    sign,
    signatureMatches(payload, signature) {
      const expected = Buffer.from(sign(payload), 'utf8');
      const given = Buffer.from(signature, 'utf8');
      // timingSafeEqual needs buffers of equal length. The length of a signature is not secret.
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
    solved: (challenge, nonce, bits) => hasZeroBits(powHash(challenge, nonce), bits),
  });
}
