// The Redis scripts of the trusted devices (R1-70, planner decisions P3 to P7). They are fixed
// texts: each value is a KEYS or an ARGV entry. Each script runs atomically in Redis. All times
// are epoch milliseconds of the service clock: the clock of the service decides the end of a
// trust, and the Redis TTL only removes old keys. The revoke script (LOGIN_TRUST_REVOKE_LUA) is in
// @prb/accounts: the break-glass command of @prb/staff runs it too.

// A new trust. Rules, in this order:
// 1. The generation of the account now is not the generation that the caller read: result 0, no
//    write (a revocation came after the read).
// 2. The old record (KEYS[4]) is deleted only when it is another key and a record of the same
//    account.
// 3. Over the cap, the oldest records of the account are deleted (before the add, so that the new
//    record always stays).
// 4. The new record and its entry in the index. The record, the index and the generation key (when
//    it is there) get the TTL.
// Result: 1.
export const LOGIN_TRUST_CREATE_LUA = `
-- KEYS: 1 new record, 2 index, 3 generation, 4 old record (KEYS[1] when there is none)
-- ARGV: 1 acct, 2 pw, 3 generation, 4 now ms, 5 endsAt ms, 6 TTL s, 7 cap
local generation = redis.call('GET', KEYS[3]) or '0'
if generation ~= ARGV[3] then return 0 end
if KEYS[4] ~= KEYS[1] and redis.call('HGET', KEYS[4], 'acct') == ARGV[1] then
  redis.call('DEL', KEYS[4])
  redis.call('ZREM', KEYS[2], KEYS[4])
end
local cap = tonumber(ARGV[7])
while redis.call('ZCARD', KEYS[2]) >= cap do
  local oldest = redis.call('ZPOPMIN', KEYS[2])
  redis.call('DEL', oldest[1])
end
redis.call('HSET', KEYS[1], 'acct', ARGV[1], 'pw', ARGV[2], 'gen', ARGV[3], 'createdAt', ARGV[4],
  'endsAt', ARGV[5])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[6]))
redis.call('ZADD', KEYS[2], tonumber(ARGV[4]), KEYS[1])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[6]))
redis.call('EXPIRE', KEYS[3], tonumber(ARGV[6]))
return 1
`;

// The check of a trust. Read only. The record and the generation are always read. Result 1 only
// when the record is of the account, has the password hash of the account now, has the generation
// of the account now, and now < endsAt. Else 0.
export const LOGIN_TRUST_CHECK_LUA = `
-- KEYS: 1 record, 2 generation
-- ARGV: 1 acct, 2 pw, 3 now ms
local r = redis.call('HMGET', KEYS[1], 'acct', 'pw', 'gen', 'endsAt')
local generation = redis.call('GET', KEYS[2]) or '0'
local endsAt = tonumber(r[4]) or 0
local ok = 1
if r[1] ~= ARGV[1] then ok = 0 end
if r[2] ~= ARGV[2] then ok = 0 end
if r[3] ~= generation then ok = 0 end
if tonumber(ARGV[3]) >= endsAt then ok = 0 end
return ok
`;

// 1 wrong password with a trust (the trusted-try limit, planner decision P7). No record: result 0.
// The count is forgotten when now >= failAt + window. The max-th wrong try in the window deletes
// the record and its entry in the index: result 1. Else the count is written: result 0. The TTL
// does not change.
export const LOGIN_TRUST_FAIL_LUA = `
-- KEYS: 1 record, 2 index
-- ARGV: 1 now ms, 2 window ms, 3 max failures
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
local now = tonumber(ARGV[1])
local f = redis.call('HMGET', KEYS[1], 'fails', 'failAt')
local fails = tonumber(f[1]) or 0
local failAt = tonumber(f[2]) or 0
if now >= failAt + tonumber(ARGV[2]) then fails = 0 end
fails = fails + 1
if fails >= tonumber(ARGV[3]) then
  redis.call('DEL', KEYS[1])
  redis.call('ZREM', KEYS[2], KEYS[1])
  return 1
end
redis.call('HSET', KEYS[1], 'fails', string.format('%.0f', fails), 'failAt',
  string.format('%.0f', now))
return 0
`;

// The end of the trust of 1 device at the log out (owner decision Q4 = b). The record (KEYS[1]) and
// its entry in the index are deleted only when the record is of the account of the session (the
// field acct, as in the create script): result 1. A record of another account or no record: no
// write, result 0.
export const LOGIN_TRUST_REVOKE_ONE_LUA = `
-- KEYS: 1 record, 2 index
-- ARGV: 1 acct
if redis.call('HGET', KEYS[1], 'acct') ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('ZREM', KEYS[2], KEYS[1])
return 1
`;
