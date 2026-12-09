// The Redis scripts of the staff login lock (R1-07, planner decision P12): a copy of the scripts
// of the candidate login lock (apps/api/src/account/session/login-attempts.scripts.ts) with other
// names. They are fixed texts: each value is a KEYS or an ARGV entry. Each script runs atomically
// in Redis. The hash staff:try:pw:<h> or staff:try:2f:<h> has the fields count, windowStart and
// lockedUntil (epoch milliseconds of the service clock). The clock of the service decides each
// end: the Redis TTL only removes old keys. A script never converts a time to a text: the service
// gives each time as an ARGV text.

// Takes 1 try before the check. Result: {1, 0} (allowed) or {0, retryAfterSeconds}.
// 1. A lock that did not end: not allowed, the seconds to its end (rounded up).
// 2. A lock that ended: the 3 fields are deleted.
// 3. A window that ended: count and windowStart are deleted.
// 4. count at the limit (wrong tries and tries in flight, or tries that ended in an error and
//    took no fail): not allowed, the seconds to the end of the window (rounded up), or the lock
//    seconds when windowStart is not set.
// 5. count + 1, windowStart is now when it is not set: allowed.
export const STAFF_TRY_TAKE_LUA = `
-- KEYS: 1 try hash
-- ARGV: 1 now, 2 max failures, 3 window ms, 4 lock s, 5 TTL s
local now = tonumber(ARGV[1])
local state = redis.call('HMGET', KEYS[1], 'count', 'windowStart', 'lockedUntil')
local count = tonumber(state[1]) or 0
local windowStart = tonumber(state[2])
local lockedUntil = tonumber(state[3])
if lockedUntil and lockedUntil > now then
  return {0, math.ceil((lockedUntil - now) / 1000)}
end
if lockedUntil then
  redis.call('HDEL', KEYS[1], 'count', 'windowStart', 'lockedUntil')
  count = 0
  windowStart = nil
end
if windowStart and windowStart + tonumber(ARGV[3]) <= now then
  redis.call('HDEL', KEYS[1], 'count', 'windowStart')
  count = 0
  windowStart = nil
end
if count >= tonumber(ARGV[2]) then
  if windowStart then
    return {0, math.ceil((windowStart + tonumber(ARGV[3]) - now) / 1000)}
  end
  return {0, tonumber(ARGV[4])}
end
redis.call('HINCRBY', KEYS[1], 'count', 1)
if not windowStart then
  redis.call('HSET', KEYS[1], 'windowStart', ARGV[1])
end
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[5]))
return {1, 0}
`;

// After a wrong password or a wrong code. When count is at the limit and no lock is set, the lock
// is set to lockedUntil. Result: 1 when this call set the lock, else 0.
export const STAFF_TRY_FAIL_LUA = `
-- KEYS: 1 try hash
-- ARGV: 1 now, 2 lockedUntil, 3 max failures, 4 TTL s
local state = redis.call('HMGET', KEYS[1], 'count', 'lockedUntil')
local count = tonumber(state[1])
local lockedUntil = tonumber(state[2])
if not count or count < tonumber(ARGV[3]) then return 0 end
if lockedUntil and lockedUntil > tonumber(ARGV[1]) then return 0 end
redis.call('HSET', KEYS[1], 'lockedUntil', ARGV[2])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
return 1
`;
