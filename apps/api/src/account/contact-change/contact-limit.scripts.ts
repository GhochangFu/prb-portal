// The Redis script of the limit of new values of a contact change (owner answer Q18; planner
// decision P13). It is a fixed text: each value is a KEYS or an ARGV entry. It runs atomically in
// Redis. The set contact:new:<h>:<IST day> holds the keyed hashes of the new values of 1 account in
// 1 IST day. The day in the key comes from the clock of the service: the Redis TTL only removes old
// keys.

// Adds the value. Result: 2 (allowed: this call added the value), 1 (allowed: the value was
// already in the set; no change) or 0 (refused: the set has the limit of values and not this value;
// no change).
export const CONTACT_NEW_VALUE_LUA = `
-- KEYS: 1 set. ARGV: 1 member, 2 limit, 3 TTL s
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 1 end
if redis.call('SCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
redis.call('SADD', KEYS[1], ARGV[1])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
return 2
`;
