// The login limit of a staff account in Redis (R1-46): the key names and the full clear, in 1 place
// for the API and the break-glass command reset-super-admin-2fa (owner review of 2026-12-16). The
// account counter, the pair delays (through the epoch) and the audit marks of step 1 are under
// staff:lim: (the names and the script are in @prb/accounts); the lock of the second factor is
// staff:try:2f:<h>. Redis holds only keyed hashes (HMAC-SHA256 with STAFF_SESSION_HMAC_KEY).
import { createHmac } from 'node:crypto';
import {
  LOGIN_LIMIT_UNLOCK_LUA,
  loginLimitAccountKey,
  loginLimitMarkKey,
  loginLimitTtlSeconds,
} from '@prb/accounts';

export const STAFF_LOGIN_LIMIT_PREFIX = 'staff:lim:';
export const STAFF_SECOND_FACTOR_PREFIX = 'staff:try:2f:';
// The 2 limit sets of the staff password reset (R1-45): the request of a code and the check of a
// code. They have the key names of the login limit and are separate from the login set.
export const STAFF_RESET_REQUEST_PREFIX = 'staff:reset:req:';
export const STAFF_RESET_VERIFY_PREFIX = 'staff:reset:ver:';
export type StaffAttemptPrefix = 'staff:try:pw:' | 'staff:try:2f:';

// The subject of an account.
export function staffAccountSubject(accountId: string): string {
  return `account:${accountId}`;
}

// The subject of an e-mail address with no account.
export function staffEmailSubject(email: string): string {
  return `email:${email}`;
}

// The key of the tries of a subject (the second factor: prefix staff:try:2f:).
export function staffAttemptKey(
  hmacKey: string,
  prefix: StaffAttemptPrefix,
  subject: string,
): string {
  return `${prefix}${createHmac('sha256', hmacKey).update(`staff-subject:${subject}`).digest('hex')}`;
}

// The Redis commands of the clear (an ioredis client has them).
export interface StaffLoginLimitRedis {
  hmget(key: string, ...fields: string[]): Promise<(string | null)[]>;
  exists(...keys: string[]): Promise<number>;
  eval(script: string, numberOfKeys: number, ...args: (string | number)[]): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
}

export interface StaffLoginLimitSettings {
  hmacKey: string; // STAFF_SESSION_HMAC_KEY
  windowSeconds: number; // STAFF_LOGIN_FAILURE_WINDOW_SECONDS
  lockSeconds: number; // STAFF_LOGIN_LOCK_SECONDS
  accountLockSeconds: number; // STAFF_LOGIN_ACCOUNT_LOCK_SECONDS
}

export interface StaffLoginUnlock {
  // True when Redis has a count, a lock or a delay of step 1, or the tries of the second factor,
  // of the account: the clear then changes data. Read only.
  held(accountId: string): Promise<boolean>;
  // The full clear: the account counter, each pair delay (the epoch), the 2 audit marks and the
  // tries of the second factor. The same clear as the unlock of the API.
  clear(accountId: string): Promise<void>;
}

export function createStaffLoginUnlock(
  redis: StaffLoginLimitRedis,
  settings: StaffLoginLimitSettings,
  now: () => Date,
): StaffLoginUnlock {
  const deps = { hmacKey: settings.hmacKey, prefix: STAFF_LOGIN_LIMIT_PREFIX };
  const keysOf = (accountId: string) => {
    const subject = staffAccountSubject(accountId);
    return {
      account: loginLimitAccountKey(deps, subject),
      marks: [
        loginLimitMarkKey(deps, subject, 'account_ip'),
        loginLimitMarkKey(deps, subject, 'account'),
      ] as const,
      secondFactor: staffAttemptKey(settings.hmacKey, STAFF_SECOND_FACTOR_PREFIX, subject),
    };
  };
  return {
    async held(accountId) {
      const keys = keysOf(accountId);
      const fields = await redis.hmget(keys.account, 'count', 'lockedUntil', 'pairUntil');
      if (fields.some((value) => value !== null)) return true;
      return (await redis.exists(keys.secondFactor)) > 0;
    },

    async clear(accountId) {
      const keys = keysOf(accountId);
      await redis.eval(
        LOGIN_LIMIT_UNLOCK_LUA,
        3,
        keys.account,
        ...keys.marks,
        now().getTime(),
        settings.windowSeconds * 1000,
        loginLimitTtlSeconds(settings),
      );
      await redis.del(keys.secondFactor);
    },
  };
}
