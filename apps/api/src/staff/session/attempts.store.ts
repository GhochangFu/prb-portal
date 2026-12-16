// The staff login lock in Redis (R1-07, planner decision P12), first a copy of the candidate login
// lock of R1-06 with a key prefix and 1 new read. Since R1-46 only the prefix staff:try:2f: is used:
// it counts the wrong codes of the second factor. The wrong passwords of step 1 use the login limit
// (common/login-limit, keys staff:lim:*); the prefix staff:try:pw: stays in the type for the store
// tests only. The subject is an account or, when no account exists, an e-mail address: the same
// rules for both, so the lock does not show which accounts exist. Redis holds only the keyed hash
// of a subject, never the subject.
import { createHmac } from 'node:crypto';
import type { Redis } from 'ioredis';
import { STAFF_TRY_FAIL_LUA, STAFF_TRY_TAKE_LUA } from './attempts.scripts.js';

export type AttemptTake = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export interface StaffAttempts {
  // Takes 1 try before the check. Not allowed: the lock is set, or the tries in flight are at the
  // limit. 1 Lua script.
  take(subject: string): Promise<AttemptTake>;
  // After a wrong password or code. locked is true when this call set the lock.
  fail(subject: string): Promise<{ locked: boolean }>;
  // After a right password or code: deletes the counter and the lock.
  succeed(subject: string): Promise<void>;
  // 0, or the whole seconds (rounded up) to the end of the lock.
  lockedSeconds(subject: string): Promise<number>;
  // The lock and the count (R1-46, for loginLock of the staff management). Read only (1 HMGET).
  // failures is count while a lock is active, or while no lock is set and the window has not
  // ended; else 0.
  state(subject: string): Promise<{ lockedSeconds: number; failures: number }>;
  // Deletes the key of the subject (the unlock by a super admin, R1-46).
  clear(subject: string): Promise<void>;
}

type ScriptArg = string | number;

// The commands that defineCommand adds to the Redis client.
interface AttemptCommands {
  staffTryTake(...args: ScriptArg[]): Promise<unknown>;
  staffTryFail(...args: ScriptArg[]): Promise<unknown>;
}

// The extra life of a key after the larger of the window and the lock. Only for the clean-up.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// The subject of an account.
export function staffAccountSubject(accountId: string): string {
  return `account:${accountId}`;
}

// The subject of an e-mail address with no account.
export function staffEmailSubject(email: string): string {
  return `email:${email}`;
}

function defineAttemptCommands(redis: Redis): AttemptCommands {
  redis.defineCommand('staffTryTake', { numberOfKeys: 1, lua: STAFF_TRY_TAKE_LUA });
  redis.defineCommand('staffTryFail', { numberOfKeys: 1, lua: STAFF_TRY_FAIL_LUA });
  return redis as unknown as AttemptCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

export function createStaffAttempts(deps: {
  redis: Redis;
  hmacKey: string; // STAFF_SESSION_HMAC_KEY
  prefix: 'staff:try:pw:' | 'staff:try:2f:';
  maxFailures: number;
  lockSeconds: number;
  windowSeconds: number;
  now: () => Date;
}): StaffAttempts {
  const { redis, hmacKey, prefix, maxFailures, lockSeconds } = deps;
  const commands = defineAttemptCommands(redis);
  const windowMs = deps.windowSeconds * MS;
  const lockMs = lockSeconds * MS;
  const ttlSeconds = Math.max(deps.windowSeconds, lockSeconds) + CLEAN_UP_SECONDS;

  const keyOf = (subject: string): string =>
    `${prefix}${createHmac('sha256', hmacKey).update(`staff-subject:${subject}`).digest('hex')}`;
  const nowMs = (): number => deps.now().getTime();

  return {
    async take(subject) {
      const result = await commands.staffTryTake(
        keyOf(subject),
        nowMs(),
        maxFailures,
        windowMs,
        lockSeconds,
        ttlSeconds,
      );
      if (!Array.isArray(result)) throw badResult();
      const [allowed, retryAfterSeconds] = result as unknown[];
      if (allowed === 1) return { allowed: true };
      if (allowed !== 0 || typeof retryAfterSeconds !== 'number' || retryAfterSeconds < 1) {
        throw badResult();
      }
      return { allowed: false, retryAfterSeconds };
    },

    async fail(subject) {
      const at = nowMs();
      const result = await commands.staffTryFail(
        keyOf(subject),
        at,
        at + lockMs,
        maxFailures,
        ttlSeconds,
      );
      if (result !== 0 && result !== 1) throw badResult();
      return { locked: result === 1 };
    },

    async succeed(subject) {
      await redis.hdel(keyOf(subject), 'count', 'windowStart', 'lockedUntil');
    },

    async lockedSeconds(subject) {
      const value = await redis.hget(keyOf(subject), 'lockedUntil');
      if (value === null) return 0;
      const lockedUntil = Number(value);
      if (!Number.isSafeInteger(lockedUntil)) throw badResult();
      const rest = lockedUntil - nowMs();
      return rest > 0 ? Math.ceil(rest / MS) : 0;
    },

    async state(subject) {
      const [count = 0, windowStart, lockedUntil] = (
        await redis.hmget(keyOf(subject), 'count', 'windowStart', 'lockedUntil')
      ).map((value) => {
        if (value === null) return undefined;
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed) || parsed < 0) throw badResult();
        return parsed;
      });
      const at = nowMs();
      if (lockedUntil !== undefined) {
        return lockedUntil > at
          ? { lockedSeconds: Math.ceil((lockedUntil - at) / MS), failures: count }
          : { lockedSeconds: 0, failures: 0 };
      }
      const open = windowStart !== undefined && windowStart + windowMs > at;
      return { lockedSeconds: 0, failures: open ? count : 0 };
    },

    async clear(subject) {
      await redis.del(keyOf(subject));
    },
  };
}
