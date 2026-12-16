// The Redis key names of a subject of the login limit (R1-46) and the script of its full clear, in
// 1 place for the API (the candidate and the staff login limit) and the break-glass command of
// @prb/staff (owner review of 2026-12-16). The pair key (with the IP address) is only in the API.
// Each name is a prefix and a keyed hash (HMAC-SHA256) of the subject: Redis never holds a login
// text, an IP address or an account ID.
import { createHmac } from 'node:crypto';

export type LoginLimitScope = 'account_ip' | 'account';

export interface LoginLimitKeyDeps {
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: string; // login:lim: or staff:lim:
}

// The extra life of a key after the window and the longest lock. Only for the clean-up.
export const LOGIN_LIMIT_CLEAN_UP_SECONDS = 60;

function hashOf(hmacKey: string, text: string): string {
  return createHmac('sha256', hmacKey).update(text).digest('hex');
}

// The account key of a subject: the account counter, the epoch and pairUntil.
export function loginLimitAccountKey(deps: LoginLimitKeyDeps, subject: string): string {
  return `${deps.prefix}a:${hashOf(deps.hmacKey, `login-limit:account:${subject}`)}`;
}

// The claim key of the unlock of a subject.
export function loginLimitClaimKey(deps: LoginLimitKeyDeps, subject: string): string {
  return `${deps.prefix}u:${hashOf(deps.hmacKey, `login-limit:unlock:${subject}`)}`;
}

// The audit mark of a subject and a scope (owner review of 2026-12-16).
export function loginLimitMarkKey(
  deps: LoginLimitKeyDeps,
  subject: string,
  scope: LoginLimitScope,
): string {
  const text = JSON.stringify([subject, scope]);
  return `${deps.prefix}m:${hashOf(deps.hmacKey, `login-limit:mark:${text}`)}`;
}

// The life of the keys of the limit (planner decision P5). With the defaults: 1860 s.
export function loginLimitTtlSeconds(settings: {
  windowSeconds: number;
  lockSeconds: number;
  accountLockSeconds: number;
}): number {
  return (
    settings.windowSeconds +
    Math.max(settings.lockSeconds, settings.accountLockSeconds) +
    LOGIN_LIMIT_CLEAN_UP_SECONDS
  );
}

// The full clear of a subject (staff unlock, 2FA reset, the break-glass command, candidate password
// reset). epoch + 1 makes each pair hash of the subject empty, with no key scan. count, lastAt,
// lockedUntil and pairUntil are deleted, and the 2 audit marks: the next lock after a clear writes
// its audit row. Result: 1 when a count in its window, an account lock or a pair delay was there,
// else 0.
export const LOGIN_LIMIT_UNLOCK_LUA = `
-- KEYS: 1 account hash, 2 and 3 the audit marks of the 2 scopes
-- ARGV: 1 now ms, 2 window ms, 3 TTL s
local now = tonumber(ARGV[1])
redis.call('DEL', KEYS[2], KEYS[3])
local a = redis.call('HMGET', KEYS[1], 'count', 'lastAt', 'lockedUntil', 'pairUntil')
local count = tonumber(a[1]) or 0
local lastAt = tonumber(a[2]) or 0
local lockedUntil = tonumber(a[3]) or 0
local pairUntil = tonumber(a[4]) or 0
local changed = 0
if count > 0 and now < math.max(lastAt, lockedUntil) + tonumber(ARGV[2]) then changed = 1 end
if lockedUntil > now or pairUntil > now then changed = 1 end
redis.call('HINCRBY', KEYS[1], 'epoch', 1)
redis.call('HDEL', KEYS[1], 'count', 'lastAt', 'lockedUntil', 'pairUntil')
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
return changed
`;
