// The paired code service of a contact change request (R1-105, lead decision L6): 1 code to the
// mobile number and 1 code to the e-mail address, both necessary, valid 1 time together. Redis
// holds only keyed hashes. A decoy (target null) runs the same scripts, uses the same limits and
// does the same hash work as a real target, so the work does not show if a request exists. The
// service sends nothing and has no log call: the caller adds the jobs to the queue.
import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { OtpConfig } from '../config.js';
import type { EnqueueInput } from '../notifier.js';
import type { Channel } from '../recipient.js';
import { otpCodeFor, otpHash, otpHashMatches } from './code.js';
import { windowNumber } from './keys.js';
import { pairAccountCounterKey, pairKeys } from './pair.keys.js';
import { PAIR_FINISH_LUA, PAIR_ISSUE_LUA, PAIR_TAKE_LUA } from './pair.scripts.js';

export { pairAccountKey } from './pair.keys.js';

export const PAIR_MAX_TRIES = 5; // for 1 set
export const PAIR_COOLDOWN_SECONDS = 60;
export const PAIR_ACCOUNT_CODES_LIMIT = 5; // sets of 1 account in 1 window
export const PAIR_ACCOUNT_COMPLETE_LIMIT = 10; // takes of 1 account in 1 window
export const PAIR_ACCOUNT_WINDOW_SECONDS = 3600;
export const PAIR_REQUEST_SETS_LIMIT = 10; // sets of 1 request
export const PAIR_REQUEST_TRIES_LIMIT = 20; // takes of 1 request

export interface PairTarget {
  requestId: string;
  mobile: string; // the normal form
  email: string; // the normal form
}

export interface PairedCodeService {
  // A new set of 2 codes. The caller adds the jobs to the queue. No jobs: a decoy or a limit.
  // target null: a decoy (random hashes). The answer never says which case it is.
  issue(input: {
    key: string;
    accountKey: string; // the result of pairAccountKey
    target: PairTarget | null;
  }): Promise<{ jobs: EnqueueInput[]; expiresAt: Date }>;
  // true only when the 2 codes are right, the set is live, and this call removed it (1 time).
  take(input: {
    key: string;
    accountKey: string;
    target: PairTarget | null;
    mobileCode: string;
    emailCode: string;
  }): Promise<boolean>;
  // Removes the set and its cooldown (after a failure of the queue). The counters stay.
  clear(key: string): Promise<void>;
}

type ScriptArg = string | number;

// The 3 commands that defineCommand adds to the Redis client.
interface PairCommands {
  crPairIssue(...args: ScriptArg[]): Promise<unknown>;
  crPairTake(...args: ScriptArg[]): Promise<unknown>;
  crPairFinish(...args: ScriptArg[]): Promise<unknown>;
}

const PURPOSE = 'contact_request';
const HASH_BYTES = 32;
// The life of the counters of a request: a request ends after 72 hours.
const REQUEST_LIFE_SECONDS = 259_200;
// The extra life of a key after the end of its value. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;
// The target of the hash work of a decoy. No request has this ID.
const DECOY_TARGET: PairTarget = {
  requestId: '00000000-0000-0000-0000-000000000000',
  mobile: '0000000000',
  email: 'decoy@decoy.invalid',
};

function definePairCommands(redis: Redis): PairCommands {
  redis.defineCommand('crPairIssue', { numberOfKeys: 4, lua: PAIR_ISSUE_LUA });
  redis.defineCommand('crPairTake', { numberOfKeys: 3, lua: PAIR_TAKE_LUA });
  redis.defineCommand('crPairFinish', { numberOfKeys: 1, lua: PAIR_FINISH_LUA });
  return redis as unknown as PairCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

function resultFlag(value: unknown): boolean {
  if (value !== 0 && value !== 1) throw badResult();
  return value === 1;
}

// The 2 stored hashes, or null when the script refused the try or found no live set.
function storedHashes(result: unknown): { mobile: string; email: string } | null {
  if (!Array.isArray(result)) throw badResult();
  if (result.length === 0) return null;
  const [mobile, email] = result as unknown[];
  if (typeof mobile !== 'string' || typeof email !== 'string') throw badResult();
  return { mobile, email };
}

function randomHash(): string {
  return randomBytes(HASH_BYTES).toString('hex');
}

export function createPairedCodeService(deps: {
  redis: Redis; // ioredis; the service adds its 3 commands to it
  config: OtpConfig;
  now?: () => Date; // default the real time
}): PairedCodeService {
  const { redis, config } = deps;
  const commands = definePairCommands(redis);
  const now = deps.now ?? (() => new Date());
  const hmacKey = config.otpHmacKey;

  // The hash binds a code to the request, the channel and the recipient.
  function codeHash(target: PairTarget, channel: Channel, code: string): Buffer {
    const recipient = `${target.requestId}:${channel === 'sms' ? target.mobile : target.email}`;
    return otpHash(hmacKey, { purpose: PURPOSE, channel, recipient, code });
  }

  return {
    async issue({ key, accountKey, target }) {
      const time = now();
      const nowMs = time.getTime();
      const expiresAt = new Date(nowMs + config.otpTtlSeconds * MS);
      const keys = pairKeys(hmacKey, key);
      // Also for a decoy: 2 codes, their 2 hashes and 2 random hashes. The hashes of a decoy are
      // random values, not hashes of codes: no code can match them.
      const codes = { mobile: otpCodeFor(config, PURPOSE), email: otpCodeFor(config, PURPOSE) };
      const hashed = {
        mobile: codeHash(target ?? DECOY_TARGET, 'sms', codes.mobile).toString('hex'),
        email: codeHash(target ?? DECOY_TARGET, 'email', codes.email).toString('hex'),
      };
      const random = { mobile: randomHash(), email: randomHash() };
      const stored = target === null ? random : hashed;
      const accepted = resultFlag(
        await commands.crPairIssue(
          pairAccountCounterKey(
            'codes',
            accountKey,
            windowNumber(time, PAIR_ACCOUNT_WINDOW_SECONDS),
          ),
          keys.cooldown,
          keys.sets,
          keys.state,
          nowMs,
          PAIR_ACCOUNT_CODES_LIMIT,
          PAIR_ACCOUNT_WINDOW_SECONDS + CLEAN_UP_SECONDS,
          nowMs + PAIR_COOLDOWN_SECONDS * MS,
          PAIR_COOLDOWN_SECONDS + CLEAN_UP_SECONDS,
          PAIR_REQUEST_SETS_LIMIT,
          REQUEST_LIFE_SECONDS + CLEAN_UP_SECONDS,
          stored.mobile,
          stored.email,
          expiresAt.getTime(),
          config.otpTtlSeconds + CLEAN_UP_SECONDS,
        ),
      );
      if (!accepted || target === null) return { jobs: [], expiresAt };
      const job = (channel: Channel, recipient: string, code: string): EnqueueInput => ({
        templateCode: `otp_${PURPOSE}_${channel}`,
        channel,
        recipient,
        variables: { code },
        purpose: PURPOSE,
        expiresAt,
      });
      return {
        jobs: [job('sms', target.mobile, codes.mobile), job('email', target.email, codes.email)],
        expiresAt,
      };
    },

    async take({ key, accountKey, target, mobileCode, emailCode }) {
      const time = now();
      const keys = pairKeys(hmacKey, key);
      const stored = storedHashes(
        await commands.crPairTake(
          pairAccountCounterKey(
            'complete',
            accountKey,
            windowNumber(time, PAIR_ACCOUNT_WINDOW_SECONDS),
          ),
          keys.tries,
          keys.state,
          time.getTime(),
          PAIR_ACCOUNT_COMPLETE_LIMIT,
          PAIR_ACCOUNT_WINDOW_SECONDS + CLEAN_UP_SECONDS,
          PAIR_REQUEST_TRIES_LIMIT,
          REQUEST_LIFE_SECONDS + CLEAN_UP_SECONDS,
          PAIR_MAX_TRIES,
        ),
      );
      // Always the 2 hashes and the 2 compares, before a result is used: the work does not show
      // if a set is live or which code is wrong.
      const random = { mobile: randomHash(), email: randomHash() };
      const expected = stored ?? random;
      const mobileRight = otpHashMatches(
        expected.mobile,
        codeHash(target ?? DECOY_TARGET, 'sms', mobileCode),
      );
      const emailRight = otpHashMatches(
        expected.email,
        codeHash(target ?? DECOY_TARGET, 'email', emailCode),
      );
      if (target === null || stored === null || !mobileRight || !emailRight) return false;
      return resultFlag(await commands.crPairFinish(keys.state, stored.mobile, stored.email));
    },

    async clear(key) {
      const keys = pairKeys(hmacKey, key);
      await redis.del(keys.state, keys.cooldown);
    },
  };
}
