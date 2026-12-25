// The 4 Redis scripts of the OTP service (design 5.2, 15, 16). They are fixed texts: each value is
// a KEYS or an ARGV entry. Each script runs atomically in Redis. All times are epoch milliseconds
// of the service clock. A decision never uses a Redis TTL: the TTLs only remove old keys.

// A request. It checks the 4 limits first, and changes no key when a limit refuses the request.
// Result: {1, 0, 0} (accepted) or {0, wait in ms, day} (refused; the longest wait of the limits; day is 1
// when the limit of the day of the recipient refuses it).
export const OTP_REQUEST_LUA = `
-- KEYS: 1 state, 2 cooldown, 3 recipient counter, 4 IP counter, 5 recipient day counter
-- ARGV: 1 now, 2 cooldown end, 3 recipient limit, 4 recipient window end, 5 IP limit,
--       6 IP window end, 7 hash, 8 expiresAt, 9 state TTL s, 10 cooldown TTL s,
--       11 recipient counter TTL s, 12 IP counter TTL s, 13 recipient day limit,
--       14 recipient day end, 15 recipient day counter TTL s
local now = tonumber(ARGV[1])
local wait = 0
local cooldownEnd = tonumber(redis.call('GET', KEYS[2]))
if cooldownEnd and now < cooldownEnd then wait = cooldownEnd - now end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[3]) then
  wait = math.max(wait, tonumber(ARGV[4]) - now)
end
if tonumber(redis.call('GET', KEYS[4]) or '0') >= tonumber(ARGV[5]) then
  wait = math.max(wait, tonumber(ARGV[6]) - now)
end
local day = 0
if tonumber(redis.call('GET', KEYS[5]) or '0') >= tonumber(ARGV[13]) then
  day = 1
  wait = math.max(wait, tonumber(ARGV[14]) - now)
end
if wait > 0 then return {0, wait, day} end
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'hash', ARGV[7], 'expiresAt', ARGV[8], 'tries', '0')
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[9]))
redis.call('SET', KEYS[2], ARGV[2], 'EX', tonumber(ARGV[10]))
if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], tonumber(ARGV[11])) end
if redis.call('INCR', KEYS[4]) == 1 then redis.call('EXPIRE', KEYS[4], tonumber(ARGV[12])) end
if redis.call('INCR', KEYS[5]) == 1 then redis.call('EXPIRE', KEYS[5], tonumber(ARGV[15])) end
return {1, 0, 0}
`;

// A try of a verify. It counts the try on the verify IP counter and on the state. The try that
// reaches the maximum removes the state. Result: {'limited', wait in ms}, {'none'} or
// {'try', stored hash, last (0 or 1)}.
export const OTP_TAKE_TRY_LUA = `
-- KEYS: 1 state, 2 verify IP counter
-- ARGV: 1 now, 2 verify IP limit, 3 verify IP window end, 4 counter TTL s, 5 max tries
local now = tonumber(ARGV[1])
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then
  return {'limited', tonumber(ARGV[3]) - now}
end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], tonumber(ARGV[4])) end
local state = redis.call('HMGET', KEYS[1], 'hash', 'expiresAt')
if not state[1] then return {'none'} end
if now >= tonumber(state[2]) then
  redis.call('DEL', KEYS[1])
  return {'none'}
end
local last = 0
if redis.call('HINCRBY', KEYS[1], 'tries', 1) >= tonumber(ARGV[5]) then
  redis.call('DEL', KEYS[1])
  last = 1
end
return {'try', state[1], last}
`;

// The end of a right verify. The service runs it only after the compare in Node.js is true. With
// last 0, it writes the token only when it removes the state: of many right verifies at the same
// time, exactly 1 gets a token. Result: 1 (token written) or 0.
export const OTP_FINISH_LUA = `
-- KEYS: 1 state, 2 token
-- ARGV: 1 hash, 2 last (0 or 1), 3 binding, 4 token expiresAt, 5 token TTL s
if ARGV[2] == '0' then
  if redis.call('HGET', KEYS[1], 'hash') ~= ARGV[1] then return 0 end
  redis.call('DEL', KEYS[1])
end
redis.call('HSET', KEYS[2], 'binding', ARGV[3], 'expiresAt', ARGV[4])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[5]))
return 1
`;

// The use of a verification token. Each use removes the token, also a use with the wrong binding.
// Result: 1 (valid) or 0.
export const OTP_CONSUME_LUA = `
-- KEYS: 1 token. ARGV: 1 now, 2 binding
local token = redis.call('HMGET', KEYS[1], 'binding', 'expiresAt')
if not token[1] then return 0 end
redis.call('DEL', KEYS[1])
if token[1] ~= ARGV[2] then return 0 end
if tonumber(ARGV[1]) >= tonumber(token[2]) then return 0 end
return 1
`;
