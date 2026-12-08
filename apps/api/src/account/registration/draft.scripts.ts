// The Redis script of the registration drafts (planner decision P13). It is a fixed text: each
// value is a KEYS or an ARGV entry. It runs atomically in Redis. The end of a draft is expiresAt
// (epoch ms of the service clock) in the value; the Redis TTL only removes old keys.

// Adds the e-mail address to a draft that has not ended. The key keeps its TTL. The numbers of a
// draft have 13 digits: cjson writes them with no change (14 significant digits).
// Result: 1 (set) or 0 (no draft, or the draft ended).
export const DRAFT_SET_EMAIL_LUA = `
-- KEYS: 1 draft
-- ARGV: 1 now, 2 email
local value = redis.call('GET', KEYS[1])
if not value then return 0 end
local draft = cjson.decode(value)
if type(draft['expiresAt']) ~= 'number' or tonumber(ARGV[1]) >= draft['expiresAt'] then
  return 0
end
draft['email'] = ARGV[2]
redis.call('SET', KEYS[1], cjson.encode(draft), 'KEEPTTL')
return 1
`;
