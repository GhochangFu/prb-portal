// The Redis scripts of the login limit (R1-46, planner decisions P2 to P6). They are fixed texts:
// each value is a KEYS or an ARGV entry. Each script runs atomically in Redis.
//
// The account hash <p>a:<h> has the fields count, lastAt, lockedUntil, pairUntil and epoch. The pair
// hash <p>p:<h> (subject and IP address) has the fields count, lastAt, delayedUntil and epoch. All
// times are epoch milliseconds of the service clock. The clock of the service decides each end: the
// Redis TTL only removes old keys. A pair hash with another epoch than the account hash is empty
// (a missing epoch is 0). A field with the value 0 is deleted, not written.
import { PAIR_DELAY_LUA } from './delay.js';

// Writes a time or a count as a whole number text (no exponent), or deletes the field for 0.
const PUT_LUA = `
local function put(key, field, value)
  if value > 0 then
    redis.call('HSET', key, field, string.format('%.0f', value))
  else
    redis.call('HDEL', key, field)
  end
end
`;

// Takes 1 try on both counters before the hash. Rules, in this order:
// 1. Read the 2 hashes. A pair hash with another epoch is empty.
// 2. A counter is forgotten when now >= max(lastAt, end of its lock or delay) + window.
// 3. An active lock or delay: refused, {0, the seconds to the later end, rounded up}. No write.
// 4. Both counts + 1, lastAt = now. The pair count at max failures or more sets a delay (and
//    pairUntil is the later of its value and the end of that delay). The account count at account
//    max failures or more sets the account lock.
// 5. The pair hash gets the epoch of the account hash. Both keys get the TTL.
// Result: {1, 0, pair delay s or 0, account lock s or 0}.
export const LOGIN_LIMIT_TAKE_LUA = `
-- KEYS: 1 account hash, 2 pair hash
-- ARGV: 1 now ms, 2 max failures, 3 delay base s, 4 cap s, 5 account max failures,
--       6 account lock s, 7 window ms, 8 TTL s
${PAIR_DELAY_LUA}
${PUT_LUA}
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[7])
local a = redis.call('HMGET', KEYS[1], 'count', 'lastAt', 'lockedUntil', 'pairUntil', 'epoch')
local p = redis.call('HMGET', KEYS[2], 'count', 'lastAt', 'delayedUntil', 'epoch')
local epoch = tonumber(a[5]) or 0
local accountCount = tonumber(a[1]) or 0
local accountLast = tonumber(a[2]) or 0
local lockedUntil = tonumber(a[3]) or 0
local pairUntil = tonumber(a[4]) or 0
local pairCount = 0
local pairLast = 0
local delayedUntil = 0
if (tonumber(p[4]) or 0) == epoch then
  pairCount = tonumber(p[1]) or 0
  pairLast = tonumber(p[2]) or 0
  delayedUntil = tonumber(p[3]) or 0
end
if now >= math.max(accountLast, lockedUntil) + window then
  accountCount = 0
  lockedUntil = 0
end
if now >= math.max(pairLast, delayedUntil) + window then
  pairCount = 0
  delayedUntil = 0
end
if lockedUntil > now or delayedUntil > now then
  return {0, math.ceil((math.max(lockedUntil, delayedUntil) - now) / 1000)}
end
accountCount = accountCount + 1
pairCount = pairCount + 1
local delaySeconds = pairDelay(pairCount, tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4]))
if delaySeconds > 0 then
  delayedUntil = now + delaySeconds * 1000
  pairUntil = math.max(pairUntil, delayedUntil)
end
local lockSeconds = 0
if accountCount >= tonumber(ARGV[5]) then
  lockSeconds = tonumber(ARGV[6])
  lockedUntil = now + lockSeconds * 1000
end
put(KEYS[1], 'count', accountCount)
put(KEYS[1], 'lastAt', now)
put(KEYS[1], 'lockedUntil', lockedUntil)
put(KEYS[1], 'pairUntil', pairUntil)
put(KEYS[2], 'count', pairCount)
put(KEYS[2], 'lastAt', now)
put(KEYS[2], 'delayedUntil', delayedUntil)
put(KEYS[2], 'epoch', epoch)
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[8]))
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[8]))
return {1, 0, delaySeconds, lockSeconds}
`;

// After a verified right password: the pair hash of this IP address is deleted, and count, lastAt
// and lockedUntil of the account hash are deleted. epoch and pairUntil stay: a pair delay of
// another IP address stays active. pairUntil is not reset when this pair set it: the take of the
// right password was allowed, so the delay of this pair had ended (pairUntil <= now), except in the
// rare race of planner point 6. Only a key scan could find the end of the other delays.
export const LOGIN_LIMIT_SUCCEED_LUA = `
-- KEYS: 1 account hash, 2 pair hash
redis.call('DEL', KEYS[2])
redis.call('HDEL', KEYS[1], 'count', 'lastAt', 'lockedUntil')
return 1
`;

// The full clear of a subject (staff unlock, 2FA reset, candidate password reset). epoch + 1 makes
// each pair hash of the subject empty, with no key scan. count, lastAt, lockedUntil and pairUntil
// are deleted, and the 2 audit marks: the next lock after a clear writes its audit row. Result: 1 when a count in its window, an account lock or a pair delay was there,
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

// Deletes the claim key only when it still has the token of this claim.
export const LOGIN_LIMIT_RELEASE_LUA = `
-- KEYS: 1 claim key
-- ARGV: 1 token
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

// The audit mark of a subject and a scope (owner review of 2026-12-16): at most 1 audit row of a new
// delay or lock for each subject, scope and window. The value is the end of the mark (epoch ms of
// the service clock). A mark whose end is after now refuses: result 0. Else the script sets the
// mark to now + window and gives its value (for the release).
export const LOGIN_LIMIT_MARK_LUA = `
-- KEYS: 1 mark key
-- ARGV: 1 now ms, 2 window ms, 3 TTL s
local now = tonumber(ARGV[1])
local markUntil = tonumber(redis.call('GET', KEYS[1]) or '0') or 0
if markUntil > now then return 0 end
local value = string.format('%.0f', now + tonumber(ARGV[2]))
redis.call('SET', KEYS[1], value, 'EX', tonumber(ARGV[3]))
return value
`;
