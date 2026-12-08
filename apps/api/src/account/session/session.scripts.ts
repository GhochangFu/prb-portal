// The Redis scripts of the sessions (planner decision P13). They are fixed texts: each value is a
// KEYS or an ARGV entry. Each script runs atomically in Redis. The times are epoch milliseconds of
// the service clock. The end of a session never uses a Redis TTL: the TTL only removes old keys.
// A script never converts a time to a text: Lua writes a large number in the e-notation.

// A new session. Result: 1.
export const SESSION_CREATE_LUA = `
-- KEYS: 1 session, 2 session set of the account
-- ARGV: 1 accountId, 2 createdAt, 3 lastSeenAt, 4 TTL s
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
export const SESSION_USE_LUA = `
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
export const SESSION_END_LUA = `
-- KEYS: 1 session
local accountId = redis.call('HGET', KEYS[1], 'accountId')
if not accountId then return nil end
redis.call('DEL', KEYS[1])
return accountId
`;

// The end of all sessions of an account and, with a new session key, 1 new session. The set holds
// only session keys; the script deletes only a member with the form of a session key. Result: the
// count of the deleted sessions.
export const SESSION_REPLACE_ALL_LUA = `
-- KEYS: 1 session set of the account, 2 new session (optional)
-- ARGV (with KEYS[2]): 1 accountId, 2 createdAt, 3 lastSeenAt, 4 TTL s
local members = redis.call('SMEMBERS', KEYS[1])
local count = 0
for _, key in ipairs(members) do
  if string.match(key, '^sess:[0-9a-f]+$') then
    count = count + redis.call('DEL', key)
  end
end
redis.call('DEL', KEYS[1])
if KEYS[2] then
  redis.call('HSET', KEYS[2], 'accountId', ARGV[1], 'createdAt', ARGV[2], 'lastSeenAt', ARGV[3])
  redis.call('EXPIRE', KEYS[2], tonumber(ARGV[4]))
  redis.call('SADD', KEYS[1], KEYS[2])
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
end
return count
`;
