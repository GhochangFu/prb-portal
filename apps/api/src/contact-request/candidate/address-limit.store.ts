// The limit of the 2 public contact request routes for 1 IP address (R1-105, reading 8): 30
// requests in 600 s, the 2 routes together. The key of an address is ipLimitKey of @prb/notify (an
// IPv6 address counts as its /64 network). Redis holds only a keyed hash of it (HMAC-SHA256 with
// OTP_HMAC_KEY) and the window number: cr:ip:<hash>:<window>. The window comes from the clock of
// the service: the Redis TTL only removes old keys. The limit does not depend on the body, so a
// refusal (429) does not show if an account exists.
import { createHmac } from 'node:crypto';
import { ipLimitKey, windowNumber } from '@prb/notify';
import type { Redis } from 'ioredis';

export const ADDRESS_LIMIT = 30;
export const ADDRESS_WINDOW_SECONDS = 600;

export interface AddressLimit {
  // Counts the request. Not allowed: retryAfterSeconds is the time to the end of the window. 1 Lua
  // script. An error of Redis goes to the caller: no request passes without its count.
  take(ip: string): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }>;
}

// Counts 1 request. Result: 1 (allowed) or 0 (the window has the limit of requests; no change).
const ADDRESS_TAKE_LUA = `
-- KEYS: 1 counter. ARGV: 1 limit, 2 TTL s
if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 0 end
if redis.call('INCR', KEYS[1]) == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2])) end
return 1
`;

// The command that defineCommand adds to the Redis client.
interface AddressLimitCommands {
  crAddressTake(...args: (string | number)[]): Promise<unknown>;
}

// The extra life of a key after the end of its window. Only for the clean-up.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

export function createAddressLimit(deps: {
  redis: Redis;
  hmacKey: string; // OTP_HMAC_KEY
  now: () => Date;
}): AddressLimit {
  const { redis, hmacKey } = deps;
  redis.defineCommand('crAddressTake', { numberOfKeys: 1, lua: ADDRESS_TAKE_LUA });
  const commands = redis as unknown as AddressLimitCommands;

  return {
    async take(ip) {
      const now = deps.now();
      const window = windowNumber(now, ADDRESS_WINDOW_SECONDS);
      const hash = createHmac('sha256', hmacKey)
        .update(`cr-ip:${ipLimitKey(ip)}`)
        .digest('hex');
      const result = await commands.crAddressTake(
        `cr:ip:${hash}:${String(window)}`,
        ADDRESS_LIMIT,
        ADDRESS_WINDOW_SECONDS + CLEAN_UP_SECONDS,
      );
      if (result === 1) return { allowed: true };
      // An unexpected result of the script. The message is a code.
      if (result !== 0) throw new Error('unexpected_redis_result');
      const end = (window + 1) * ADDRESS_WINDOW_SECONDS * MS;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((end - now.getTime()) / MS)),
      };
    },
  };
}
