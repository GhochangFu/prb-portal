// The login limit in Redis (R1-46, brief D1). Each login subject has 2 counters: the pair counter
// (the subject and the limit key of the IP address) with a growing delay, and the account counter
// (the subject from all IP addresses) with a short fixed lock. A try counts at the take, before the
// hash (planner decision P6). The candidate runtime and the staff runtime each make 1 store with
// their own key prefix, HMAC key and settings. Redis holds only keyed hashes (HMAC-SHA256) of a
// subject and of an IP limit key, never the login text, the IP address or the account ID.
import { createHmac } from 'node:crypto';
import { ipLimitKey } from '@prb/notify';
import type { Redis } from 'ioredis';
import { LOGIN_LIMIT_TAKE_LUA } from './login-limit.scripts.js';

export type LockScope = 'account_ip' | 'account';

export interface NewLock {
  scope: LockScope;
  seconds: number;
}

export type LimitTake =
  // The delays and locks that this take set. 'account_ip' comes first.
  { allowed: true; locks: NewLock[] } | { allowed: false; retryAfterSeconds: number };

export interface LoginLimitDeps {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: 'login:lim:' | 'staff:lim:';
  maxFailures: number; // *LOGIN_MAX_FAILURES
  delayBaseSeconds: number; // *LOGIN_DELAY_BASE_SECONDS
  lockSeconds: number; // *LOGIN_LOCK_SECONDS: the cap of the pair delay
  accountMaxFailures: number; // *LOGIN_ACCOUNT_MAX_FAILURES
  accountLockSeconds: number; // *LOGIN_ACCOUNT_LOCK_SECONDS
  windowSeconds: number; // *LOGIN_FAILURE_WINDOW_SECONDS
  now: () => Date;
}

export interface LoginLimit {
  // Takes 1 try on both counters before the hash (1 Lua script). A refused take changes nothing.
  take(subject: string, ip: string): Promise<LimitTake>;
}

type ScriptArg = string | number;

// The commands that defineCommand adds to the Redis client.
interface LimitCommands {
  loginLimitTake(...args: ScriptArg[]): Promise<unknown>;
}

// The extra life of a key after the window and the longest lock. Only for the clean-up.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

function hashOf(hmacKey: string, text: string): string {
  return createHmac('sha256', hmacKey).update(text).digest('hex');
}

// The key names of a subject and an IP address (planner decision P2). For the store and the tests.
export function loginLimitKeys(
  deps: Pick<LoginLimitDeps, 'hmacKey' | 'prefix'>,
  subject: string,
  ip: string,
): { account: string; pair: string; claim: string } {
  const { hmacKey, prefix } = deps;
  const pair = JSON.stringify([subject, ipLimitKey(ip)]);
  return {
    account: `${prefix}a:${hashOf(hmacKey, `login-limit:account:${subject}`)}`,
    pair: `${prefix}p:${hashOf(hmacKey, `login-limit:pair:${pair}`)}`,
    claim: `${prefix}u:${hashOf(hmacKey, `login-limit:unlock:${subject}`)}`,
  };
}

function defineLimitCommands(redis: Redis): LimitCommands {
  redis.defineCommand('loginLimitTake', { numberOfKeys: 2, lua: LOGIN_LIMIT_TAKE_LUA });
  return redis as unknown as LimitCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// The result of the take script as a LimitTake.
function takeResult(result: unknown): LimitTake {
  if (!Array.isArray(result)) throw badResult();
  const [allowed, retryAfterSeconds, delaySeconds, lockSeconds] = result as unknown[];
  if (allowed === 0) {
    if (!isWholeNumber(retryAfterSeconds) || retryAfterSeconds < 1) throw badResult();
    return { allowed: false, retryAfterSeconds };
  }
  if (allowed !== 1 || !isWholeNumber(delaySeconds) || !isWholeNumber(lockSeconds)) {
    throw badResult();
  }
  const locks: NewLock[] = [];
  if (delaySeconds > 0) locks.push({ scope: 'account_ip', seconds: delaySeconds });
  if (lockSeconds > 0) locks.push({ scope: 'account', seconds: lockSeconds });
  return { allowed: true, locks };
}

export function createLoginLimit(deps: LoginLimitDeps): LoginLimit {
  const commands = defineLimitCommands(deps.redis);
  const windowMs = deps.windowSeconds * MS;
  // Planner decision P5. With the defaults: 1860 s.
  const ttlSeconds =
    deps.windowSeconds + Math.max(deps.lockSeconds, deps.accountLockSeconds) + CLEAN_UP_SECONDS;
  const nowMs = (): number => deps.now().getTime();

  return {
    async take(subject, ip) {
      const names = loginLimitKeys(deps, subject, ip);
      const result = await commands.loginLimitTake(
        names.account,
        names.pair,
        nowMs(),
        deps.maxFailures,
        deps.delayBaseSeconds,
        deps.lockSeconds,
        deps.accountMaxFailures,
        deps.accountLockSeconds,
        windowMs,
        ttlSeconds,
      );
      return takeResult(result);
    },
  };
}
