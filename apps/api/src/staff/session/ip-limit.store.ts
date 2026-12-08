// The login limit of 1 IP address in Redis (R1-07, planner decisions P11 and P12): limit requests
// in a window. A window starts at its first request and ends windowSeconds later. staff:ip:<h> is a
// hash with count and windowStart (epoch ms of the service clock). <h> is the keyed hash of the IP
// limit key of the address (ipLimitKey of @prb/notify: an IPv4 address, or the /64 network of an
// IPv6 address). Redis holds no address. The clock of the service decides the end: the Redis TTL
// only removes old keys.
import { createHmac } from 'node:crypto';
import { ipLimitKey } from '@prb/notify';
import type { Redis } from 'ioredis';
import type { AttemptTake } from './attempts.store.js';

export interface StaffIpLimit {
  take(ip: string): Promise<AttemptTake>;
}

// Takes 1 request. A script never converts a time to a text. Result: {1, 0} (allowed) or
// {0, retryAfterSeconds} (the seconds to the end of the window, rounded up). A refused request
// does not count.
export const STAFF_IP_TAKE_LUA = `
-- KEYS: 1 IP hash
-- ARGV: 1 now, 2 limit, 3 window ms, 4 TTL s
local now = tonumber(ARGV[1])
local state = redis.call('HMGET', KEYS[1], 'count', 'windowStart')
local count = tonumber(state[1]) or 0
local windowStart = tonumber(state[2])
if not windowStart or windowStart + tonumber(ARGV[3]) <= now then
  redis.call('DEL', KEYS[1])
  redis.call('HSET', KEYS[1], 'count', 1, 'windowStart', ARGV[1])
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
  return {1, 0}
end
if count >= tonumber(ARGV[2]) then
  return {0, math.ceil((windowStart + tonumber(ARGV[3]) - now) / 1000)}
end
redis.call('HINCRBY', KEYS[1], 'count', 1)
return {1, 0}
`;

type ScriptArg = string | number;

interface IpLimitCommands {
  staffIpTake(...args: ScriptArg[]): Promise<unknown>;
}

// The extra life of a key after the window. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

export function createStaffIpLimit(deps: {
  redis: Redis;
  hmacKey: string; // STAFF_SESSION_HMAC_KEY
  limit: number;
  windowSeconds: number;
  now: () => Date;
}): StaffIpLimit {
  const { redis, hmacKey, limit } = deps;
  redis.defineCommand('staffIpTake', { numberOfKeys: 1, lua: STAFF_IP_TAKE_LUA });
  const commands = redis as unknown as IpLimitCommands;
  const windowMs = deps.windowSeconds * MS;
  const ttlSeconds = deps.windowSeconds + CLEAN_UP_SECONDS;

  const keyOf = (ip: string): string =>
    `staff:ip:${createHmac('sha256', hmacKey)
      .update(`ip:${ipLimitKey(ip)}`)
      .digest('hex')}`;

  return {
    async take(ip) {
      const result = await commands.staffIpTake(
        keyOf(ip),
        deps.now().getTime(),
        limit,
        windowMs,
        ttlSeconds,
      );
      if (!Array.isArray(result)) throw badResult();
      const [allowed, retryAfterSeconds] = result as unknown[];
      if (allowed === 1) return { allowed: true };
      if (allowed !== 0 || typeof retryAfterSeconds !== 'number' || retryAfterSeconds < 1) {
        throw badResult();
      }
      return { allowed: false, retryAfterSeconds };
    },
  };
}
