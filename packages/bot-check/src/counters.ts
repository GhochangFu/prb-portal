// The counters of the bot check: the requests of 1 action for each IP address and for each device
// in a fixed window. A key holds a keyed hash, never the IP address or the device ID.
import type { Redis } from 'ioredis';
import type { BotCheckAction } from './challenge.js';

// Counts 1 request on the 2 counters, in 1 atomic script. Result: {IP count, device count}.
export const BOT_COUNT_LUA = `
-- KEYS: 1 IP counter, 2 device counter. ARGV: 1 counter TTL s
local ip = redis.call('INCR', KEYS[1])
if ip == 1 then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1])) end
local device = redis.call('INCR', KEYS[2])
if device == 1 then redis.call('EXPIRE', KEYS[2], tonumber(ARGV[1])) end
return {ip, device}
`;

export function botIpCounterKey(action: BotCheckAction, ipHash: string, window: number): string {
  return `bot:ip:${action}:${ipHash}:${String(window)}`;
}

export function botDeviceCounterKey(
  action: BotCheckAction,
  deviceHash: string,
  window: number,
): string {
  return `bot:dev:${action}:${deviceHash}:${String(window)}`;
}

// The command that defineCommand adds to the Redis client.
interface CounterCommands {
  botCount(ipKey: string, deviceKey: string, ttlSeconds: number): Promise<unknown>;
}

export interface Counts {
  ip: number;
  device: number;
}

// The function that counts 1 request. It adds the command botCount to the Redis client.
export function createCounter(
  redis: Redis,
): (ipKey: string, deviceKey: string, ttlSeconds: number) => Promise<Counts> {
  redis.defineCommand('botCount', { numberOfKeys: 2, lua: BOT_COUNT_LUA });
  const commands = redis as unknown as CounterCommands;
  return async (ipKey, deviceKey, ttlSeconds) => {
    const result = await commands.botCount(ipKey, deviceKey, ttlSeconds);
    const [ip, device] = Array.isArray(result) ? (result as unknown[]) : [];
    if (typeof ip !== 'number' || typeof device !== 'number') {
      // An unexpected result of the script. The message is a code.
      throw new Error('unexpected_redis_result');
    }
    return { ip, device };
  };
}
