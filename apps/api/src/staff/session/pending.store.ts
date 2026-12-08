// The pending login of a staff account in Redis (R1-07, planner decision P12): the state between
// step 1 (the password) and step 2 (the second factor or the enrolment). A token is 32 random bytes
// (base64url). Redis holds only the keyed hash of a token: staff:pend:<h> is a hash with accountId,
// createdAt, generation and, after the start of an enrolment, enrolStarted. The clock of the
// service decides the end: the Redis TTL only removes old keys.
import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { STAFF_TOKEN_PATTERN } from './staff-session.store.js';

export interface PendingRecord {
  accountId: string;
  createdAt: number; // epoch ms of the service clock
  generation: string; // the generation of the sessions of the account at step 1
  enrolStarted: boolean;
}

export interface PendingStore {
  create(accountId: string, generation: string): Promise<{ token: string }>;
  // undefined when the key is not there or now - createdAt >= pendingSeconds * 1000 (then the key
  // is deleted). 1 Lua script. A token of a bad form makes no Redis call.
  read(token: string): Promise<PendingRecord | undefined>;
  // true 1 time: false when it was set before or when the pending is not there. 1 Lua script.
  markEnrolStarted(token: string): Promise<boolean>;
  // Removes the mark of markEnrolStarted (the write of the start failed), so a new start of the
  // same pending works. Nothing to do when the pending is not there.
  clearEnrolStarted(token: string): Promise<void>;
  end(token: string): Promise<void>;
}

// The read of a pending. A script never converts a time to a text. Result: {'none'} or
// {'ok', accountId, createdAt, generation, enrolStarted}; enrolStarted is missing when it is not
// set.
export const PENDING_READ_LUA = `
-- KEYS: 1 pending
-- ARGV: 1 now, 2 life ms
local pending = redis.call('HMGET', KEYS[1], 'accountId', 'createdAt', 'generation', 'enrolStarted')
if not pending[1] then return {'none'} end
local createdAt = tonumber(pending[2])
if not createdAt or not pending[3] or tonumber(ARGV[1]) - createdAt >= tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  return {'none'}
end
return {'ok', pending[1], pending[2], pending[3], pending[4]}
`;

// The start of an enrolment: sets enrolStarted only when the pending is there and the field is not
// set. Result: 1 when this call set it, else 0.
export const PENDING_MARK_LUA = `
-- KEYS: 1 pending
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
return redis.call('HSETNX', KEYS[1], 'enrolStarted', '1')
`;

type ScriptArg = string | number;

interface PendingCommands {
  staffPendingRead(...args: ScriptArg[]): Promise<unknown>;
  staffPendingMark(...args: ScriptArg[]): Promise<unknown>;
}

const TOKEN_BYTES = 32;
// The extra life of a key after the end. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

function definePendingCommands(redis: Redis): PendingCommands {
  redis.defineCommand('staffPendingRead', { numberOfKeys: 1, lua: PENDING_READ_LUA });
  redis.defineCommand('staffPendingMark', { numberOfKeys: 1, lua: PENDING_MARK_LUA });
  return redis as unknown as PendingCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw badResult();
  return value;
}

export function createPendingStore(deps: {
  redis: Redis;
  hmacKey: string; // STAFF_SESSION_HMAC_KEY
  pendingSeconds: number;
  now: () => Date;
}): PendingStore {
  const { redis, hmacKey } = deps;
  const commands = definePendingCommands(redis);
  const lifeMs = deps.pendingSeconds * MS;
  const ttlSeconds = deps.pendingSeconds + CLEAN_UP_SECONDS;

  const pendingKey = (token: string): string =>
    `staff:pend:${createHmac('sha256', hmacKey).update(`pending:${token}`).digest('hex')}`;

  return {
    async create(accountId, generation) {
      const token = randomBytes(TOKEN_BYTES).toString('base64url');
      const key = pendingKey(token);
      const createdAt = String(deps.now().getTime());
      await redis
        .multi()
        .hset(key, 'accountId', accountId, 'createdAt', createdAt, 'generation', generation)
        .expire(key, ttlSeconds)
        .exec();
      return { token };
    },

    async read(token) {
      // A value of another form is never a token: no Redis call.
      if (!STAFF_TOKEN_PATTERN.test(token)) return undefined;
      const result = await commands.staffPendingRead(
        pendingKey(token),
        deps.now().getTime(),
        lifeMs,
      );
      if (!Array.isArray(result)) throw badResult();
      const [state, accountId, createdAt, generation, enrolStarted] = result as unknown[];
      if (state === 'none') return undefined;
      if (state !== 'ok') throw badResult();
      const created = Number(text(createdAt));
      if (!Number.isSafeInteger(created)) throw badResult();
      return {
        accountId: text(accountId),
        createdAt: created,
        generation: text(generation),
        enrolStarted: enrolStarted === '1',
      };
    },

    async markEnrolStarted(token) {
      if (!STAFF_TOKEN_PATTERN.test(token)) return false;
      const result = await commands.staffPendingMark(pendingKey(token));
      if (result !== 0 && result !== 1) throw badResult();
      return result === 1;
    },

    async clearEnrolStarted(token) {
      if (!STAFF_TOKEN_PATTERN.test(token)) return;
      await redis.hdel(pendingKey(token), 'enrolStarted');
    },

    async end(token) {
      if (!STAFF_TOKEN_PATTERN.test(token)) return;
      await redis.del(pendingKey(token));
    },
  };
}
