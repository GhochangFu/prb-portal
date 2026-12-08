// The fake adapter, for tests and development only (the settings refuse it in other
// environments). The challenge has the same form as of pow. The signature is 43 characters 'A',
// and the nonce 'pass' is the right solution. The action, the expiry and the one-time mark are
// checked as for pow.
import type { Redis } from 'ioredis';
import { createChallengeAdapter } from './challenge.js';
import type { BotCheckAdapter } from './challenge.js';

// The key of the keyed hashes with the adapter fake. It is not a secret.
export const FAKE_HMAC_KEY = 'bot-check-fake';
const FAKE_SIGNATURE = 'A'.repeat(43);
const FAKE_NONCE = 'pass';

export function createFakeAdapter(deps: {
  redis: Redis;
  difficultyBits: number;
  challengeTtlSeconds: number;
  now?: () => Date;
}): BotCheckAdapter {
  return createChallengeAdapter({
    redis: deps.redis,
    markKey: FAKE_HMAC_KEY,
    difficultyBits: deps.difficultyBits,
    challengeTtlSeconds: deps.challengeTtlSeconds,
    now: deps.now ?? (() => new Date()),
    sign: () => FAKE_SIGNATURE,
    signatureMatches: (_payload, signature) => signature === FAKE_SIGNATURE,
    solved: (_challenge, nonce) => nonce === FAKE_NONCE,
  });
}
