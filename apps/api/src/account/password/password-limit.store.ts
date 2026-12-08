// The day limit of the password change (owner review 2 I1 (b)): at most 3 committed changes for
// each account in 1 IST day. Redis holds only a keyed hash (HMAC-SHA256 with SESSION_HMAC_KEY),
// never the account ID: pwchange:<hash of pwchange-account:<account ID>>:<IST day> is a counter.
// A change takes a place before the check of the current password, so no more than 3 changes of
// a day can run past the limit at the same time, and gives the place back when it does not
// commit. The TTL is the end of the IST day plus 60 s.
import { createHmac } from 'node:crypto';
import { endOfIstDay, istDay } from '@prb/audit';
import type { Redis } from 'ioredis';
import { PASSWORD_CHANGE_RELEASE_LUA, PASSWORD_CHANGE_TAKE_LUA } from './password-limit.scripts.js';

const PASSWORD_CHANGES_PER_DAY = 3;

export type PasswordChangePlace =
  | { allowed: true; release(): Promise<void> } // release: gives the place back (1 Lua script)
  | { allowed: false; retryAfterSeconds: number };

export interface PasswordChangeLimit {
  // Takes 1 place of the account in the IST day of the clock. Not allowed: the places of the day
  // are taken; retryAfterSeconds is the time to 00:00 IST of the next day. 1 Lua script.
  take(accountId: string): Promise<PasswordChangePlace>;
}

// The commands that defineCommand adds to the Redis client.
interface PasswordLimitCommands {
  passwordChangeTake(...args: (string | number)[]): Promise<unknown>;
  passwordChangeRelease(...args: (string | number)[]): Promise<unknown>;
}

// The extra life of a key after the end of its day. Only for the clean-up.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

export function createPasswordChangeLimit(deps: {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY
  now: () => Date;
  limit?: number; // default PASSWORD_CHANGES_PER_DAY
}): PasswordChangeLimit {
  const { redis, hmacKey } = deps;
  redis.defineCommand('passwordChangeTake', { numberOfKeys: 1, lua: PASSWORD_CHANGE_TAKE_LUA });
  redis.defineCommand('passwordChangeRelease', {
    numberOfKeys: 1,
    lua: PASSWORD_CHANGE_RELEASE_LUA,
  });
  const commands = redis as unknown as PasswordLimitCommands;
  const limit = deps.limit ?? PASSWORD_CHANGES_PER_DAY;
  const hash = (text: string): string => createHmac('sha256', hmacKey).update(text).digest('hex');

  return {
    async take(accountId) {
      const now = deps.now();
      const day = istDay(now);
      const secondsLeft = Math.max(1, Math.ceil((endOfIstDay(day).getTime() - now.getTime()) / MS));
      const key = `pwchange:${hash(`pwchange-account:${accountId}`)}:${day}`;
      const result = await commands.passwordChangeTake(key, limit, secondsLeft + CLEAN_UP_SECONDS);
      if (result === 0) return { allowed: false, retryAfterSeconds: secondsLeft };
      if (result !== 1) throw badResult();
      return {
        allowed: true,
        async release() {
          const released = await commands.passwordChangeRelease(key);
          if (released !== 0 && released !== 1) throw badResult();
        },
      };
    },
  };
}
