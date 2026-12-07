// All keys and values of a Redis as 1 text, so that a test can check that no key and no value
// holds a secret. The values are not escaped: a search for a text finds it as it is.
import type { Redis } from 'ioredis';

async function values(redis: Redis, key: string, type: string): Promise<string[]> {
  switch (type) {
    case 'string':
      return [(await redis.get(key)) ?? ''];
    case 'hash':
      return Object.entries(await redis.hgetall(key)).map(([field, value]) => `${field} ${value}`);
    case 'list':
      return redis.lrange(key, 0, -1);
    case 'set':
      return (await redis.smembers(key)).sort();
    case 'zset':
      return redis.zrange(key, 0, -1, 'WITHSCORES');
    case 'stream':
      return (await redis.xrange(key, '-', '+')).map(([id, fields]) => [id, ...fields].join(' '));
    default:
      return [];
  }
}

export async function dumpRedis(redis: Redis): Promise<string> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, found] = await redis.scan(cursor, 'COUNT', 1000);
    keys.push(...found);
    cursor = next;
  } while (cursor !== '0');
  const lines: string[] = [];
  for (const key of [...new Set(keys)].sort()) {
    const type = await redis.type(key);
    if (type === 'none') continue;
    lines.push(`${key} (${type})`);
    for (const value of await values(redis, key, type)) lines.push(`  ${value}`);
  }
  return lines.join('\n');
}
