// The delay formula of the login limit (R1-46, brief D1): the delay of the pair counter grows from
// the base and stops at the cap. The function and the Lua text give the same numbers.
import { startOwnRedis, type OwnRedis } from '@prb/testing';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAIR_DELAY_LUA, pairDelaySeconds } from '../src/common/login-limit/delay.js';

const COUNTS = [0, 1, 4, 5, 6, 7, 8, 9, 10, 64, 1000, Number.MAX_SAFE_INTEGER];

let own: OwnRedis;
let redis: Redis;

beforeAll(async () => {
  own = await startOwnRedis();
  redis = new Redis(own.url, { maxRetriesPerRequest: 1 });
});

afterAll(async () => {
  redis.disconnect();
  await own.stop();
});

describe('pairDelaySeconds', () => {
  it('TC-R1-46-01 the pair delay grows 60, 120, 240, 480 and stops at the cap', async () => {
    const rule = { maxFailures: 5, baseSeconds: 60, capSeconds: 900 };
    const results = COUNTS.map((count) => pairDelaySeconds(count, rule));
    expect(results).toEqual([0, 0, 0, 60, 120, 240, 480, 900, 900, 900, 900, 900]);
    for (const result of results) expect(Number.isSafeInteger(result)).toBe(true);

    const small = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) =>
      pairDelaySeconds(count, { maxFailures: 3, baseSeconds: 1, capSeconds: 60 }),
    );
    expect(small).toEqual([0, 1, 2, 4, 8, 16, 32, 60, 60]);

    const large = [8, 9, 10, 11, 12].map((count) =>
      pairDelaySeconds(count, { maxFailures: 5, baseSeconds: 60, capSeconds: 3600 }),
    );
    expect(large).toEqual([480, 960, 1920, 3600, 3600]);

    for (const count of COUNTS) {
      const lua = await redis.eval(
        `${PAIR_DELAY_LUA} return pairDelay(tonumber(ARGV[1]), 5, 60, 900)`,
        0,
        String(count),
      );
      expect(lua).toBe(pairDelaySeconds(count, rule));
    }
  });
});
