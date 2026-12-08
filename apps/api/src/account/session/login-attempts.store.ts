// The login lock of the candidates in Redis (owner value: locked 900 s after 5 wrong tries;
// LOGIN_FAILURE_WINDOW_SECONDS from the first wrong try; planner decision P13). The subject of a
// login is its account or, when no account exists, its login text: the same rules for both, so the
// lock does not show which accounts exist. Redis holds only the keyed hash of a subject, never the
// subject: login:try:<h>.
import { createHmac } from 'node:crypto';
import { loginText, type LoginId } from '@prb/accounts';
import type { Redis } from 'ioredis';
import { LOGIN_FAIL_LUA, LOGIN_TAKE_LUA } from './login-attempts.scripts.js';

export type AttemptTake = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export interface LoginAttempts {
  // Takes 1 try before the hash. Not allowed: the lock is set, or the tries in flight are at the
  // limit. 1 Lua script.
  take(subject: string): Promise<AttemptTake>;
  // After a wrong password. locked is true when this call set the lock.
  fail(subject: string): Promise<{ locked: boolean }>;
  // After a verified right password: deletes the counter and the lock (owner review 2 M2). A wrong
  // try at the same time can set the lock after this login took its try; the right password
  // removes it. A login that is already locked gets no verify (take), so it never comes here.
  succeed(subject: string): Promise<void>;
  clear(subject: string): Promise<void>; // deletes the counter and the lock
}

type ScriptArg = string | number;

// The commands that defineCommand adds to the Redis client.
interface AttemptCommands {
  loginTake(...args: ScriptArg[]): Promise<unknown>;
  loginFail(...args: ScriptArg[]): Promise<unknown>;
}

// The extra life of a key after the larger of the window and the lock. Only for the clean-up.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// The subject of an account.
export function accountSubject(accountId: string): string {
  return `account:${accountId}`;
}

// The subject of a login text with no account.
export function loginSubject(login: LoginId): string {
  return `login:${loginText(login)}`;
}

function defineAttemptCommands(redis: Redis): AttemptCommands {
  redis.defineCommand('loginTake', { numberOfKeys: 1, lua: LOGIN_TAKE_LUA });
  redis.defineCommand('loginFail', { numberOfKeys: 1, lua: LOGIN_FAIL_LUA });
  return redis as unknown as AttemptCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

export function createLoginAttempts(deps: {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY
  maxFailures: number;
  lockSeconds: number;
  windowSeconds: number;
  now: () => Date;
}): LoginAttempts {
  const { redis, hmacKey, maxFailures, lockSeconds } = deps;
  const commands = defineAttemptCommands(redis);
  const windowMs = deps.windowSeconds * MS;
  const lockMs = lockSeconds * MS;
  const ttlSeconds = Math.max(deps.windowSeconds, lockSeconds) + CLEAN_UP_SECONDS;

  const keyOf = (subject: string): string =>
    `login:try:${createHmac('sha256', hmacKey).update(`login-subject:${subject}`).digest('hex')}`;
  const nowMs = (): number => deps.now().getTime();

  return {
    async take(subject) {
      const result = await commands.loginTake(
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
      const result = await commands.loginFail(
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

    async clear(subject) {
      await redis.del(keyOf(subject));
    },
  };
}
