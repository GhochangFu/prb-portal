// The 3 Redis scripts of the paired code service (R1-105). They are fixed texts: each value is a
// KEYS or an ARGV entry. Each script runs atomically in Redis. All times are epoch milliseconds of
// the service clock. A decision never uses a Redis TTL: the TTLs only remove old keys. No script
// knows if the target is a decoy.

// A new set. It checks the 3 limits first, and changes no key when a limit refuses the set. A new
// set replaces the old set. Result: 1 (stored) or 0 (refused).
export const PAIR_ISSUE_LUA = `
-- KEYS: 1 account codes counter, 2 cooldown, 3 sets counter, 4 state
-- ARGV: 1 now, 2 account limit, 3 account counter TTL s, 4 cooldown end, 5 cooldown TTL s,
--       6 sets limit, 7 sets counter TTL s, 8 mobile hash, 9 email hash, 10 expiresAt,
--       11 state TTL s
local accountCount = tonumber(redis.call('GET', KEYS[1]) or '0')
local cooldownEnd = tonumber(redis.call('GET', KEYS[2]) or '0')
local sets = tonumber(redis.call('GET', KEYS[3]) or '0')
if accountCount >= tonumber(ARGV[2]) then return 0 end
if tonumber(ARGV[1]) < cooldownEnd then return 0 end
if sets >= tonumber(ARGV[6]) then return 0 end
if redis.call('INCR', KEYS[1]) == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3])) end
redis.call('SET', KEYS[2], ARGV[4], 'EX', tonumber(ARGV[5]))
if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], tonumber(ARGV[7])) end
redis.call('DEL', KEYS[4])
redis.call('HSET', KEYS[4], 'mobileHash', ARGV[8], 'emailHash', ARGV[9], 'expiresAt', ARGV[10],
  'tries', '0')
redis.call('EXPIRE', KEYS[4], tonumber(ARGV[11]))
return 1
`;

// A try of a pair. It counts the try on the account and on the request, also when there is no
// live set, and then on the set. Result: {mobile hash, email hash} or {} (refused or no live set).
export const PAIR_TAKE_LUA = `
-- KEYS: 1 account complete counter, 2 request tries counter, 3 state
-- ARGV: 1 now, 2 account limit, 3 account counter TTL s, 4 request tries limit,
--       5 request tries counter TTL s, 6 max tries of a set
local accountCount = tonumber(redis.call('GET', KEYS[1]) or '0')
local requestTries = tonumber(redis.call('GET', KEYS[2]) or '0')
if accountCount >= tonumber(ARGV[2]) then return {} end
if requestTries >= tonumber(ARGV[4]) then return {} end
if redis.call('INCR', KEYS[1]) == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3])) end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], tonumber(ARGV[5])) end
local state = redis.call('HMGET', KEYS[3], 'mobileHash', 'emailHash', 'expiresAt', 'tries')
if not state[1] then return {} end
if tonumber(ARGV[1]) >= tonumber(state[3]) then return {} end
if tonumber(state[4]) >= tonumber(ARGV[6]) then return {} end
redis.call('HINCRBY', KEYS[3], 'tries', 1)
return {state[1], state[2]}
`;

// The end of a right pair. The service runs it only after the 2 compares in Node.js are true. It
// removes the set only when the 2 hashes are still the stored hashes: of many right takes at the
// same time, exactly 1 gets 1, and a set that a new set replaced gives 0. Result: 1 or 0.
export const PAIR_FINISH_LUA = `
-- KEYS: 1 state. ARGV: 1 mobile hash, 2 email hash
local state = redis.call('HMGET', KEYS[1], 'mobileHash', 'emailHash')
if state[1] ~= ARGV[1] or state[2] ~= ARGV[2] then return 0 end
redis.call('DEL', KEYS[1])
return 1
`;
