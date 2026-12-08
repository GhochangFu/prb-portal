// The Redis scripts of the day limit of the password change (owner review 2 I1 (b), as owner
// answer Q18). They are fixed texts: each value is a KEYS or an ARGV entry. Each script runs
// atomically in Redis. The counter pwchange:<h>:<IST day> is the count of the places of 1 account
// in 1 IST day: a change takes a place before its work and gives it back when it does not commit.
// The day in the key comes from the clock of the service: the Redis TTL only removes old keys.

// Takes 1 place. Result: 1 (allowed: the counter is 1 more) or 0 (refused: the counter is at the
// limit; no change).
export const PASSWORD_CHANGE_TAKE_LUA = `
-- KEYS: 1 counter. ARGV: 1 limit, 2 TTL s
if (tonumber(redis.call('GET', KEYS[1])) or 0) >= tonumber(ARGV[1]) then return 0 end
redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
return 1
`;

// Gives back 1 place. The counter never goes below 0. Result: 1 (given back) or 0 (no place).
export const PASSWORD_CHANGE_RELEASE_LUA = `
-- KEYS: 1 counter
if (tonumber(redis.call('GET', KEYS[1])) or 0) <= 0 then return 0 end
redis.call('DECR', KEYS[1])
return 1
`;
