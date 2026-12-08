// The limit of new values of a contact change (owner answer Q18): at most 3 different new values for
// each account in 1 IST day. Redis holds only keyed hashes (HMAC-SHA256 with SESSION_HMAC_KEY),
// never the account ID or a value: contact:new:<hash of the account>:<IST day> is a set of the
// hashes of contact-new:<channel>:<normal value>. The TTL is the end of the IST day plus 60 s. A
// request that added a value gives it back when an R1-05 limit refuses its OTP (owner review 2
// M3): a refused value takes no place of the day.
import { createHmac } from 'node:crypto';
import { endOfIstDay, istDay } from '@prb/audit';
import type { Channel } from '@prb/notify';
import type { Redis } from 'ioredis';
import { CONTACT_NEW_VALUE_LUA } from './contact-limit.scripts.js';

const CONTACT_NEW_VALUES_PER_DAY = 3;

export type ContactValueTake =
  // release: removes the value when this take added it (SREM). A value that an earlier take of the
  // day added stays counted: then release does nothing.
  { allowed: true; release(): Promise<void> } | { allowed: false; retryAfterSeconds: number };

export interface ContactValueLimit {
  // Adds the normal new value to the values of the account of the IST day. A value that is
  // already there is not counted again. Not allowed: the account has the limit of other values;
  // retryAfterSeconds is the time to the end of the IST day. 1 Lua script.
  take(input: { accountId: string; channel: Channel; value: string }): Promise<ContactValueTake>;
}

// The command that defineCommand adds to the Redis client.
interface ContactLimitCommands {
  contactNewValue(...args: (string | number)[]): Promise<unknown>;
}

// The extra life of a key after the end of its day. Only for the clean-up.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

export function createContactValueLimit(deps: {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY
  now: () => Date;
  limit?: number; // default CONTACT_NEW_VALUES_PER_DAY
}): ContactValueLimit {
  const { redis, hmacKey } = deps;
  redis.defineCommand('contactNewValue', { numberOfKeys: 1, lua: CONTACT_NEW_VALUE_LUA });
  const commands = redis as unknown as ContactLimitCommands;
  const limit = deps.limit ?? CONTACT_NEW_VALUES_PER_DAY;
  const hash = (text: string): string => createHmac('sha256', hmacKey).update(text).digest('hex');

  return {
    async take({ accountId, channel, value }) {
      const now = deps.now();
      const day = istDay(now);
      const secondsLeft = Math.max(1, Math.ceil((endOfIstDay(day).getTime() - now.getTime()) / MS));
      const key = `contact:new:${hash(`contact-account:${accountId}`)}:${day}`;
      const member = hash(`contact-new:${channel}:${value}`);
      const result = await commands.contactNewValue(
        key,
        member,
        limit,
        secondsLeft + CLEAN_UP_SECONDS,
      );
      if (result === 0) return { allowed: false, retryAfterSeconds: secondsLeft };
      if (result === 1) return { allowed: true, release: () => Promise.resolve() };
      // An unexpected result of the script. The message is a code.
      if (result !== 2) throw new Error('unexpected_redis_result');
      return {
        allowed: true,
        async release() {
          await redis.srem(key, member);
        },
      };
    },
  };
}
