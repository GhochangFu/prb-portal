// The login limit in Redis (R1-46, brief D1). Each login subject has 2 counters: the pair counter
// (the subject and the limit key of the IP address) with a growing delay, and the account counter
// (the subject from all IP addresses) with a short fixed lock. A try counts at the take, before the
// hash (planner decision P6). The candidate runtime and the staff runtime each make 1 store with
// their own key prefix, HMAC key and settings. Redis holds only keyed hashes (HMAC-SHA256) of a
// subject and of an IP limit key, never the login text, the IP address or the account ID.
import { createHmac, randomBytes } from 'node:crypto';
import {
  LOGIN_LIMIT_CLEAN_UP_SECONDS,
  LOGIN_LIMIT_UNLOCK_LUA,
  loginLimitAccountKey,
  loginLimitClaimKey,
  loginLimitMarkKey,
  loginLimitTtlSeconds,
  type LoginLimitScope,
} from '@prb/accounts';
import { ipLimitKey } from '@prb/notify';
import type { Redis } from 'ioredis';
import {
  LOGIN_LIMIT_MARK_LUA,
  LOGIN_LIMIT_RELEASE_LUA,
  LOGIN_LIMIT_SUCCEED_LUA,
  LOGIN_LIMIT_TAKE_LUA,
} from './login-limit.scripts.js';

// The key names of a subject are in @prb/accounts (1 place with the break-glass command of
// @prb/staff, owner review of 2026-12-16).
export { loginLimitMarkKey };

export type LockScope = LoginLimitScope;

export interface NewLock {
  scope: LockScope;
  seconds: number;
}

// Allowed: locks has the delays and locks that this take set ('account_ip' first).
// passedAccountLock is present only when a trusted take passed an active account lock (R1-70).
export type LimitTake =
  | { allowed: true; locks: NewLock[]; passedAccountLock?: true }
  | { allowed: false; retryAfterSeconds: number };

export interface LoginLimitState {
  lockedSeconds: number; // the rest of the account lock, rounded up, or 0
  failures: number; // the account count in its window, or 0
}

export interface UnlockClaim {
  release(): Promise<void>; // deletes the claim key only when it still has the token of this claim
}

// The audit mark of a subject and a scope: the first new lock of the window has it.
export interface LockMark {
  release(): Promise<void>; // deletes the mark only when it still has the value of this mark
}

export interface LoginLimitDeps {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  // The login sets, and the 2 sets of the staff password reset (R1-45).
  prefix: 'login:lim:' | 'staff:lim:' | 'staff:reset:req:' | 'staff:reset:ver:';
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
  // trusted (R1-70, a valid trust of the account): the account lock does not refuse the take; the
  // pair delay does. The take still counts and can set a new delay or lock.
  take(subject: string, ip: string, options?: { trusted?: boolean }): Promise<LimitTake>;
  // After a verified right password: the pair hash of this IP address is deleted, and count, lastAt
  // and lockedUntil of the account hash are deleted. epoch and pairUntil stay: the take of this
  // request was allowed, so the delay of this IP address had ended, and a pairUntil after now is a
  // delay of another IP address. A reset of pairUntil would hide that delay. 1 script.
  succeed(subject: string, ip: string): Promise<void>;
  // The account counter only. A pair delay is not in it. Read only (1 HMGET, the window rule).
  state(subject: string): Promise<LoginLimitState>;
  // The rest of the latest pair delay of the subject (pairUntil), rounded up, or 0. Read only. A
  // delay of any IP address counts: the staff view and the staff unlock use it (owner review).
  delayedSeconds(subject: string): Promise<number>;
  // true when the account lock is active, or a pair delay of the subject is active (pairUntil).
  lockActive(subject: string): Promise<boolean>;
  // Always: epoch + 1, and count, lastAt, lockedUntil and pairUntil are deleted (1 script, no key
  // scan). Gives true when a count in its window, an account lock or a pair delay was there.
  unlockAll(subject: string): Promise<boolean>;
  // SET <claim key> <random token> NX PX. undefined when another claim is there.
  claimUnlock(subject: string): Promise<UnlockClaim | undefined>;
  // The audit mark of the subject and the scope for 1 window (from now). undefined when a mark of
  // an earlier lock of the window is there (owner review of 2026-12-16: at most 1 audit row).
  markLock(subject: string, scope: LockScope): Promise<LockMark | undefined>;
}

type ScriptArg = string | number;

// The commands that defineCommand adds to the Redis client.
interface LimitCommands {
  loginLimitTake(...args: ScriptArg[]): Promise<unknown>;
  loginLimitSucceed(...args: ScriptArg[]): Promise<unknown>;
  loginLimitUnlock(...args: ScriptArg[]): Promise<unknown>;
  loginLimitRelease(...args: ScriptArg[]): Promise<unknown>;
  loginLimitMark(...args: ScriptArg[]): Promise<unknown>;
}

// The extra life of a key after the window and the longest lock. Only for the clean-up.
const CLEAN_UP_SECONDS = LOGIN_LIMIT_CLEAN_UP_SECONDS;
const MS = 1000;
// The life of an unlock claim: 2 unlock requests at the same time give 1 claim (planner decision
// P7). The claim ends by itself when its request stops before the release.
const CLAIM_MS = 10_000;

function hashOf(hmacKey: string, text: string): string {
  return createHmac('sha256', hmacKey).update(text).digest('hex');
}

type KeyDeps = Pick<LoginLimitDeps, 'hmacKey' | 'prefix'>;

const accountKeyOf = loginLimitAccountKey;
const claimKeyOf = loginLimitClaimKey;

// The key names of a subject and an IP address (planner decision P2). For the store and the tests.
export function loginLimitKeys(
  deps: KeyDeps,
  subject: string,
  ip: string,
): { account: string; pair: string; claim: string } {
  const pair = JSON.stringify([subject, ipLimitKey(ip)]);
  return {
    account: accountKeyOf(deps, subject),
    pair: `${deps.prefix}p:${hashOf(deps.hmacKey, `login-limit:pair:${pair}`)}`,
    claim: claimKeyOf(deps, subject),
  };
}

function defineLimitCommands(redis: Redis): LimitCommands {
  redis.defineCommand('loginLimitTake', { numberOfKeys: 2, lua: LOGIN_LIMIT_TAKE_LUA });
  redis.defineCommand('loginLimitSucceed', { numberOfKeys: 2, lua: LOGIN_LIMIT_SUCCEED_LUA });
  redis.defineCommand('loginLimitUnlock', { numberOfKeys: 3, lua: LOGIN_LIMIT_UNLOCK_LUA });
  redis.defineCommand('loginLimitRelease', { numberOfKeys: 1, lua: LOGIN_LIMIT_RELEASE_LUA });
  redis.defineCommand('loginLimitMark', { numberOfKeys: 1, lua: LOGIN_LIMIT_MARK_LUA });
  return redis as unknown as LimitCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

// A time or a count field of a hash. A missing field is 0.
function fieldNumber(value: string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw badResult();
  return parsed;
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// The result of the take script as a LimitTake.
function takeResult(result: unknown): LimitTake {
  if (!Array.isArray(result)) throw badResult();
  const [allowed, retryAfterSeconds, delaySeconds, lockSeconds, passed] = result as unknown[];
  if (allowed === 0) {
    if (!isWholeNumber(retryAfterSeconds) || retryAfterSeconds < 1) throw badResult();
    return { allowed: false, retryAfterSeconds };
  }
  if (
    allowed !== 1 ||
    !isWholeNumber(delaySeconds) ||
    !isWholeNumber(lockSeconds) ||
    (passed !== 0 && passed !== 1)
  ) {
    throw badResult();
  }
  const locks: NewLock[] = [];
  if (delaySeconds > 0) locks.push({ scope: 'account_ip', seconds: delaySeconds });
  if (lockSeconds > 0) locks.push({ scope: 'account', seconds: lockSeconds });
  return passed === 1
    ? { allowed: true, locks, passedAccountLock: true }
    : { allowed: true, locks };
}

export function createLoginLimit(deps: LoginLimitDeps): LoginLimit {
  const { redis } = deps;
  const commands = defineLimitCommands(redis);
  const windowMs = deps.windowSeconds * MS;
  // Planner decision P5. With the defaults: 1860 s.
  const ttlSeconds = loginLimitTtlSeconds(deps);
  const nowMs = (): number => deps.now().getTime();

  return {
    async take(subject, ip, options) {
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
        options?.trusted === true ? 1 : 0,
      );
      return takeResult(result);
    },

    async succeed(subject, ip) {
      const names = loginLimitKeys(deps, subject, ip);
      await commands.loginLimitSucceed(names.account, names.pair);
    },

    async state(subject) {
      const account = accountKeyOf(deps, subject);
      const [count = 0, lastAt = 0, lockedUntil = 0] = (
        await redis.hmget(account, 'count', 'lastAt', 'lockedUntil')
      ).map(fieldNumber);
      const at = nowMs();
      if (count === 0 || at >= Math.max(lastAt, lockedUntil) + windowMs) {
        return { lockedSeconds: 0, failures: 0 };
      }
      const lockedSeconds = lockedUntil > at ? Math.ceil((lockedUntil - at) / MS) : 0;
      return { lockedSeconds, failures: count };
    },

    async delayedSeconds(subject) {
      const account = accountKeyOf(deps, subject);
      const pairUntil = fieldNumber(await redis.hget(account, 'pairUntil'));
      const at = nowMs();
      return pairUntil > at ? Math.ceil((pairUntil - at) / MS) : 0;
    },

    async lockActive(subject) {
      const account = accountKeyOf(deps, subject);
      const [lockedUntil = 0, pairUntil = 0] = (
        await redis.hmget(account, 'lockedUntil', 'pairUntil')
      ).map(fieldNumber);
      const at = nowMs();
      return lockedUntil > at || pairUntil > at;
    },

    async unlockAll(subject) {
      const account = accountKeyOf(deps, subject);
      const result = await commands.loginLimitUnlock(
        account,
        loginLimitMarkKey(deps, subject, 'account_ip'),
        loginLimitMarkKey(deps, subject, 'account'),
        nowMs(),
        windowMs,
        ttlSeconds,
      );
      if (result !== 0 && result !== 1) throw badResult();
      return result === 1;
    },

    async claimUnlock(subject) {
      const claim = claimKeyOf(deps, subject);
      const token = randomBytes(16).toString('base64url');
      const set = await redis.set(claim, token, 'PX', CLAIM_MS, 'NX');
      if (set === null) return undefined;
      return {
        async release() {
          await commands.loginLimitRelease(claim, token);
        },
      };
    },

    async markLock(subject, scope) {
      const mark = loginLimitMarkKey(deps, subject, scope);
      const result = await commands.loginLimitMark(
        mark,
        nowMs(),
        windowMs,
        deps.windowSeconds + CLEAN_UP_SECONDS,
      );
      if (result === 0) return undefined;
      if (typeof result !== 'string') throw badResult();
      return {
        async release() {
          await commands.loginLimitRelease(mark, result);
        },
      };
    },
  };
}

// The audit row of a new delay or lock, at most 1 time for each subject, scope and window (owner
// review of 2026-12-16): a spray of wrong tries for many login texts cannot grow the audit table
// with 1 row for each lock. write runs only when this lock gets the mark of the window. A failed
// write frees the mark, so the next lock writes the row. The log line and the metric of each
// lock stay (the caller writes them for each event). Gives true when write ran.
export async function auditLockOnce(
  limit: LoginLimit,
  subject: string,
  scope: LockScope,
  write: () => Promise<void>,
): Promise<boolean> {
  const mark = await limit.markLock(subject, scope);
  if (mark === undefined) return false;
  try {
    await write();
  } catch (error) {
    await mark.release().catch(() => undefined);
    throw error;
  }
  return true;
}
