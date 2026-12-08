// The sessions of the staff accounts in Redis (R1-07, planner decision P12). A copy of the session
// store of the candidates (apps/api/src/account/session/session.store.ts) with other names and other
// key prefixes. A token is 32 random bytes (base64url). Redis holds only the keyed hash of a token,
// never the token: staff:sess:<h> is a hash with accountId, createdAt and lastSeenAt,
// staff:sess:acct:<h> is the set of the session keys of 1 account, and staff:sess:gen:<h> is the
// generation of the sessions of 1 account (no TTL). The clock of the service decides each end.
import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  STAFF_SESSION_CREATE_LUA,
  STAFF_SESSION_END_LUA,
  STAFF_SESSION_REPLACE_ALL_LUA,
  STAFF_SESSION_USE_LUA,
} from './staff-session.scripts.js';

// The prefix __Host- (ASVS V3.4.4): a browser keeps the cookie only with Secure, Path=/ and no
// Domain. The names are not the name of the candidate cookie.
export const STAFF_SESSION_COOKIE = '__Host-prb_staff';
export const STAFF_PENDING_COOKIE = '__Host-prb_staff_pending';
// The form of a token: 43 characters of base64url (32 bytes).
export const STAFF_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface StaffSessionRecord {
  accountId: string;
  createdAt: number; // epoch ms of the service clock
  lastSeenAt: number;
}

// The result of a rotation: the new token, or 'refused' (no new session).
export type StaffRotateResult = { token: string } | 'refused';

export interface StaffSessionStore {
  // The generation of the sessions of the account: a text, '0' when the key is not there. A login
  // reads it before its checks and gives it to create.
  generation(accountId: string): Promise<string>;
  // A new session: createdAt and lastSeenAt are the clock. undefined: the generation is not the
  // given generation now (an end of all sessions or a rotation came after the read), and no
  // session is made. 1 Lua script.
  create(accountId: string, generation: string): Promise<{ token: string } | undefined>;
  // The session of the token, or undefined when it does not exist or its idle or absolute end is
  // reached (then the key is deleted). touch true sets lastSeenAt to the clock. 1 Lua script.
  use(token: string, options: { touch: boolean }): Promise<StaffSessionRecord | undefined>;
  end(token: string): Promise<boolean>; // true when a session was deleted
  // Ends all sessions of the account and increases its generation.
  endAll(accountId: string): Promise<void>;
  // Ends all sessions of the account, increases its generation and makes 1 new session with the
  // same createdAt. 'refused': the session of currentToken is not there now; all sessions of the
  // account end, and no new session is made. 1 Lua script.
  rotate(current: StaffSessionRecord, currentToken: string): Promise<StaffRotateResult>;
}

// The new session after a change of a secret: a rotation of the session of the request. When the
// rotation fails, all sessions of the account end. Each error goes into failures, in its sequence.
// Gives the result of the rotation, or undefined when the rotation failed. A refused rotation
// already ended all sessions: no second end. A staff copy of rotateOrEndAll of
// apps/api/src/account/session/session.store.ts.
export async function rotateOrEndAll(
  sessions: StaffSessionStore,
  session: { token: string; record: StaffSessionRecord },
  failures: unknown[],
): Promise<StaffRotateResult | undefined> {
  const { token, record } = session;
  try {
    return await sessions.rotate(record, token);
  } catch (error) {
    failures.push(error);
    try {
      await sessions.endAll(record.accountId);
    } catch (endError) {
      failures.push(endError);
    }
    return undefined;
  }
}

type ScriptArg = string | number;

// The commands that defineCommand adds to the Redis client.
interface StaffSessionCommands {
  staffSessionCreate(...args: ScriptArg[]): Promise<unknown>;
  staffSessionUse(...args: ScriptArg[]): Promise<unknown>;
  staffSessionEnd(...args: ScriptArg[]): Promise<unknown>;
  staffSessionEndAll(...args: ScriptArg[]): Promise<unknown>;
  staffSessionRotate(...args: ScriptArg[]): Promise<unknown>;
}

const TOKEN_BYTES = 32;
// The extra life of a key after the absolute end. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

function defineStaffSessionCommands(redis: Redis): StaffSessionCommands {
  redis.defineCommand('staffSessionCreate', { numberOfKeys: 3, lua: STAFF_SESSION_CREATE_LUA });
  redis.defineCommand('staffSessionUse', { numberOfKeys: 1, lua: STAFF_SESSION_USE_LUA });
  redis.defineCommand('staffSessionEnd', { numberOfKeys: 1, lua: STAFF_SESSION_END_LUA });
  redis.defineCommand('staffSessionEndAll', {
    numberOfKeys: 2,
    lua: STAFF_SESSION_REPLACE_ALL_LUA,
  });
  redis.defineCommand('staffSessionRotate', {
    numberOfKeys: 4,
    lua: STAFF_SESSION_REPLACE_ALL_LUA,
  });
  return redis as unknown as StaffSessionCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw badResult();
  return value;
}

function time(value: unknown): number {
  const result = Number(text(value));
  if (!Number.isSafeInteger(result)) throw badResult();
  return result;
}

export function createStaffSessionStore(deps: {
  redis: Redis;
  hmacKey: string; // STAFF_SESSION_HMAC_KEY
  idleSeconds: number;
  absoluteSeconds: number;
  now: () => Date;
}): StaffSessionStore {
  const { redis, hmacKey } = deps;
  const commands = defineStaffSessionCommands(redis);
  const idleMs = deps.idleSeconds * MS;
  const absoluteMs = deps.absoluteSeconds * MS;
  const ttlSeconds = deps.absoluteSeconds + CLEAN_UP_SECONDS;

  const keyedHash = (value: string): string =>
    createHmac('sha256', hmacKey).update(value).digest('hex');
  const sessionKey = (token: string): string => `staff:sess:${keyedHash(`session:${token}`)}`;
  const accountKey = (accountId: string): string =>
    `staff:sess:acct:${keyedHash(`account:${accountId}`)}`;
  const generationKey = (accountId: string): string =>
    `staff:sess:gen:${keyedHash(`account:${accountId}`)}`;
  const newToken = (): string => randomBytes(TOKEN_BYTES).toString('base64url');
  const nowMs = (): number => deps.now().getTime();

  // Removes the key of an ended session from the set of its account.
  async function forget(accountId: string, key: string): Promise<void> {
    await redis.srem(accountKey(accountId), key);
  }

  return {
    async generation(accountId) {
      return (await redis.get(generationKey(accountId))) ?? '0';
    },

    async create(accountId, generation) {
      const token = newToken();
      const at = nowMs();
      const result = await commands.staffSessionCreate(
        sessionKey(token),
        accountKey(accountId),
        generationKey(accountId),
        accountId,
        at,
        at,
        ttlSeconds,
        generation,
      );
      if (result === 0) return undefined;
      if (result !== 1) throw badResult();
      return { token };
    },

    async use(token, options) {
      // A value of another form is never a token: no Redis call.
      if (!STAFF_TOKEN_PATTERN.test(token)) return undefined;
      const key = sessionKey(token);
      const result = await commands.staffSessionUse(
        key,
        nowMs(),
        idleMs,
        absoluteMs,
        options.touch ? 1 : 0,
      );
      if (!Array.isArray(result)) throw badResult();
      const [state, accountId, createdAt, lastSeenAt] = result as unknown[];
      if (state === 'none') return undefined;
      if (state === 'ended') {
        await forget(text(accountId), key);
        return undefined;
      }
      if (state !== 'ok') throw badResult();
      return {
        accountId: text(accountId),
        createdAt: time(createdAt),
        lastSeenAt: time(lastSeenAt),
      };
    },

    async end(token) {
      if (!STAFF_TOKEN_PATTERN.test(token)) return false;
      const key = sessionKey(token);
      const accountId = await commands.staffSessionEnd(key);
      if (accountId === null) return false;
      await forget(text(accountId), key);
      return true;
    },

    async endAll(accountId) {
      await commands.staffSessionEndAll(
        accountKey(accountId),
        generationKey(accountId),
        ttlSeconds,
      );
    },

    async rotate(current, currentToken) {
      const token = newToken();
      const result = await commands.staffSessionRotate(
        accountKey(current.accountId),
        generationKey(current.accountId),
        sessionKey(token),
        sessionKey(currentToken),
        ttlSeconds,
        current.accountId,
        current.createdAt,
        nowMs(),
      );
      if (result === -1) return 'refused';
      if (typeof result !== 'number' || result < 0) throw badResult();
      return { token };
    },
  };
}
