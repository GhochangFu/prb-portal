// The last accepted TOTP step of each staff account in Redis (R1-07, planner decision P4): a code
// is accepted 1 time, and no code of an earlier step is accepted after it. staff:totp:step:<h>
// holds the step. Redis holds only the keyed hash of the account ID. The steps s-1 to s+1 are 90 s,
// so a key of 600 s is enough.
import { createHmac } from 'node:crypto';
import type { Redis } from 'ioredis';

export interface TotpStepStore {
  // true when step is larger than the stored step (or no step is stored); then step is stored.
  accept(accountId: string, step: number): Promise<boolean>;
  // Removes the stored step of the account: a new secret (a 2FA reset, an enrolment start) starts
  // with no step, so its first code is not refused as a replay of a code of the old secret.
  clear(accountId: string): Promise<void>;
}

// 1 atomic check and write. Result: 1 (accepted) or 0 (the same or an earlier step).
export const TOTP_STEP_ACCEPT_LUA = `
-- KEYS: 1 step key
-- ARGV: 1 step, 2 TTL s
local stored = tonumber(redis.call('GET', KEYS[1]))
if stored and tonumber(ARGV[1]) <= stored then return 0 end
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[2]))
return 1
`;

interface TotpStepCommands {
  staffTotpAccept(...args: (string | number)[]): Promise<unknown>;
}

const STEP_TTL_SECONDS = 600;

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

export function createTotpStepStore(deps: { redis: Redis; hmacKey: string }): TotpStepStore {
  const { redis, hmacKey } = deps;
  redis.defineCommand('staffTotpAccept', { numberOfKeys: 1, lua: TOTP_STEP_ACCEPT_LUA });
  const commands = redis as unknown as TotpStepCommands;

  const keyOf = (accountId: string): string =>
    `staff:totp:step:${createHmac('sha256', hmacKey).update(`account:${accountId}`).digest('hex')}`;

  return {
    async accept(accountId, step) {
      if (!Number.isSafeInteger(step) || step < 0) throw new Error('bad_totp_step');
      const result = await commands.staffTotpAccept(keyOf(accountId), step, STEP_TTL_SECONDS);
      if (result !== 0 && result !== 1) throw badResult();
      return result === 1;
    },
    async clear(accountId) {
      await redis.del(keyOf(accountId));
    },
  };
}
