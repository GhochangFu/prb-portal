// The Redis scripts of the staff sessions (R1-07, planner decision P12): a copy of the scripts of
// the candidate sessions (apps/api/src/account/session/session.scripts.ts) with other names and
// the key pattern of the staff sessions. They are fixed texts: each value is a KEYS or an ARGV
// entry. Each script runs atomically in Redis. The times are epoch milliseconds of the service
// clock. The end of a session never uses a Redis TTL: the TTL only removes old keys. A script never
// converts a time to a text: Lua writes a large number in the e-notation.

// A new session, only when the generation of the sessions of the account is still the generation
// that the caller read before its check (owner review 2 M4): an end of all sessions (a password
// reset) or a rotation (a password change, a change of mobile) in between increases it. A missing
// generation key is '0'. The script also removes from the set each member whose session key is not
// there now (owner review 2 M1: a session that the TTL ended). Result: 1, or 0 (refused: the
// generation changed; no change).
export const STAFF_SESSION_CREATE_LUA = `
-- KEYS: 1 session, 2 session set of the account, 3 generation of the account
-- ARGV: 1 accountId, 2 createdAt, 3 lastSeenAt, 4 TTL s, 5 generation
if (redis.call('GET', KEYS[3]) or '0') ~= ARGV[5] then return 0 end
local members = redis.call('SMEMBERS', KEYS[2])
for _, key in ipairs(members) do
  if redis.call('EXISTS', key) == 0 then redis.call('SREM', KEYS[2], key) end
end
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'accountId', ARGV[1], 'createdAt', ARGV[2], 'lastSeenAt', ARGV[3])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
redis.call('SADD', KEYS[2], KEYS[1])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[4]))
return 1
`;

// The use of a session. A session ends when now - lastSeenAt >= idle or now - createdAt >=
// absolute: then the script deletes it. With touch 1, lastSeenAt becomes now (never an earlier
// time). Result: {'none'}, {'ended', accountId} or {'ok', accountId, createdAt, lastSeenAt}.
export const STAFF_SESSION_USE_LUA = `
-- KEYS: 1 session
-- ARGV: 1 now, 2 idle ms, 3 absolute ms, 4 touch (1 or 0)
local session = redis.call('HMGET', KEYS[1], 'accountId', 'createdAt', 'lastSeenAt')
if not session[1] then return {'none'} end
local now = tonumber(ARGV[1])
local createdAt = tonumber(session[2])
local lastSeenAt = tonumber(session[3])
if not createdAt or not lastSeenAt or now - lastSeenAt >= tonumber(ARGV[2])
    or now - createdAt >= tonumber(ARGV[3]) then
  redis.call('DEL', KEYS[1])
  return {'ended', session[1]}
end
if ARGV[4] == '1' and now > lastSeenAt then
  redis.call('HSET', KEYS[1], 'lastSeenAt', ARGV[1])
  return {'ok', session[1], session[2], ARGV[1]}
end
return {'ok', session[1], session[2], session[3]}
`;

// The end of 1 session. Result: the accountId of the deleted session, or nil.
export const STAFF_SESSION_END_LUA = `
-- KEYS: 1 session
local accountId = redis.call('HGET', KEYS[1], 'accountId')
if not accountId then return nil end
redis.call('DEL', KEYS[1])
return accountId
`;

// The end of all sessions of an account and, with a new session key, 1 new session. The set holds
// only session keys; the script deletes only a member with the form of a session key. The script
// increases the generation of the account (owner review 2 M4), so a login that read the
// generation before cannot make a session after this script. The generation key has no TTL
// (item gate run 5 G8): a key that expired would start again at 0, and an INCR could then give a
// value that a login read before. PERSIST also removes a TTL that an earlier version set. A
// rotation (KEYS[3] and KEYS[4]) makes the new session only when the current session KEYS[4] is
// still there (item gate run 4 G5): when an end of all sessions (a disable or a 2FA reset), a
// rotation or a log out came first, the script still ends all sessions of the account, but it
// writes no session. Result: the count of the deleted sessions, or -1 (the rotation was refused).
export const STAFF_SESSION_REPLACE_ALL_LUA = `
-- KEYS: 1 session set of the account, 2 generation of the account; for a rotation also
--   3 new session, 4 current session
-- ARGV: 1 TTL s; with KEYS[3]: 2 accountId, 3 createdAt, 4 lastSeenAt
local current = 1
if KEYS[4] then current = redis.call('EXISTS', KEYS[4]) end
local members = redis.call('SMEMBERS', KEYS[1])
local count = 0
for _, key in ipairs(members) do
  if string.match(key, '^staff:sess:[0-9a-f]+$') then
    count = count + redis.call('DEL', key)
  end
end
redis.call('DEL', KEYS[1])
redis.call('INCR', KEYS[2])
redis.call('PERSIST', KEYS[2])
if KEYS[3] then
  if current == 0 then return -1 end
  redis.call('HSET', KEYS[3], 'accountId', ARGV[2], 'createdAt', ARGV[3], 'lastSeenAt', ARGV[4])
  redis.call('EXPIRE', KEYS[3], tonumber(ARGV[1]))
  redis.call('SADD', KEYS[1], KEYS[3])
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return count
`;
