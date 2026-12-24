// A limit of the requests of 1 IP address in a fixed window, in Redis (R1-97). The script is the
// one of the staff login limit (staff/session/ip-limit.store.ts): a window starts at its first
// request and ends windowSeconds later. The key is <prefix><h>: a hash with count and windowStart
// (epoch ms of the service clock). <h> is the keyed hash of the IP limit key of the address
// (ipLimitKey of @prb/notify: an IPv4 address, or the /64 network of an IPv6 address). Redis holds
// no address. The clock of the service decides the end: the Redis TTL only removes old keys.
import { createHmac } from 'node:crypto';
import { ipLimitKey } from '@prb/notify';
import type { Redis } from 'ioredis';
import { STAFF_IP_TAKE_LUA } from '../staff/session/ip-limit.store.js';
import type { AttemptTake } from '../staff/session/attempts.store.js';

export interface IpWindowLimit {
  /** Takes 1 request. A refused request does not count. Throws when Redis does not answer. */
  take(ip: string): Promise<AttemptTake>;
}

// The extra life of a key after the window. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

export function createIpWindowLimit(deps: {
  redis: Redis;
  hmacKey: string;
  prefix: string; // the key prefix, for example public:drives:ip:
  command: string; // the name of the command on the Redis client, 1 for each limit
  limit: number;
  windowSeconds: number;
  now: () => Date;
}): IpWindowLimit {
  const { redis, command, limit } = deps;
  redis.defineCommand(command, { numberOfKeys: 1, lua: STAFF_IP_TAKE_LUA });
  const commands = redis as unknown as Record<
    string,
    (...args: (string | number)[]) => Promise<unknown>
  >;
  const windowMs = deps.windowSeconds * MS;
  const ttlSeconds = deps.windowSeconds + CLEAN_UP_SECONDS;

  const keyOf = (ip: string): string =>
    `${deps.prefix}${createHmac('sha256', deps.hmacKey)
      .update(`ip:${ipLimitKey(ip)}`)
      .digest('hex')}`;

  return {
    async take(ip) {
      const result = await commands[command]?.(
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
