// The sessions of the candidates in Redis (design 15, 16; owner answer Q3; planner decision P13).
// A token is 32 random bytes (base64url). Redis holds only the keyed hash of a token, never the
// token: sess:<h> is a hash with accountId, createdAt and lastSeenAt, sess:acct:<h> is the set of
// the session keys of 1 account, and sess:gen:<h> is the generation of the sessions of 1 account
// (owner review 2 M4; the same <h> as the set; no TTL, item gate run 5 G8). The clock of the
// service decides each end.
import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import {
  SESSION_CREATE_LUA,
  SESSION_END_LUA,
  SESSION_REPLACE_ALL_LUA,
  SESSION_USE_LUA,
} from './session.scripts.js';

// The prefix __Host- (ASVS V3.4.4): a browser keeps the cookie only with Secure, Path=/ and no
// Domain, so a subdomain cannot set or replace it. cookieText of @prb/http gives these attributes.
export const SESSION_COOKIE = '__Host-prb_session';
// The form of a token: 43 characters of base64url (32 bytes).
export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface SessionRecord {
  accountId: string;
  createdAt: number; // epoch ms of the service clock
  lastSeenAt: number;
}

export interface SessionStore {
  // The generation of the sessions of the account (owner review 2 M4): a text, '0' when the key is
  // not there. A login reads it before the check of the password and gives it to create.
  generation(accountId: string): Promise<string>;
  // A new session: createdAt and lastSeenAt are the clock. The token is 32 random bytes (base64url).
  // undefined: the generation is not the given generation now (an end of all sessions or a
  // rotation came after the read), and no session is made. 1 Lua script.
  create(accountId: string, generation: string): Promise<{ token: string } | undefined>;
  // The session of the token, or undefined when it does not exist or its idle or absolute end is
  // reached (then the key is deleted). touch true sets lastSeenAt to the clock. 1 Lua script.
  use(token: string, options: { touch: boolean }): Promise<SessionRecord | undefined>;
  end(token: string): Promise<boolean>; // true when a session was deleted
  // Ends all sessions of the account and increases its generation.
  endAll(accountId: string): Promise<void>;
  // Ends all sessions of the account, increases its generation and makes 1 new session with the
  // same createdAt. 'refused': the session of currentToken is not there now (an end of all
  // sessions, a rotation or a log out came first); all sessions of the account end, and no new
  // session is made (item gate run 4 G5). 1 Lua script.
  rotate(current: SessionRecord, currentToken: string): Promise<RotateResult>;
}

// The result of a rotation: the new token, or 'refused' (no new session).
export type RotateResult = { token: string } | 'refused';

// The new session after a change of a secret (owner answer Q9): a rotation of the session of the
// request. When the rotation fails, all sessions of the account end. Each error goes into
// failures, in its sequence. Gives the result of the rotation, or undefined when the rotation
// failed. A refused rotation already ended all sessions: no second end.
export async function rotateOrEndAll(
  sessions: SessionStore,
  session: { token: string; record: SessionRecord },
  failures: unknown[],
): Promise<RotateResult | undefined> {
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
interface SessionCommands {
  sessionCreate(...args: ScriptArg[]): Promise<unknown>;
  sessionUse(...args: ScriptArg[]): Promise<unknown>;
  sessionEnd(...args: ScriptArg[]): Promise<unknown>;
  sessionEndAll(...args: ScriptArg[]): Promise<unknown>;
  sessionRotate(...args: ScriptArg[]): Promise<unknown>;
}

const TOKEN_BYTES = 32;
// The extra life of a key after the absolute end. Only for the clean-up of Redis.
const CLEAN_UP_SECONDS = 60;
const MS = 1000;

function defineSessionCommands(redis: Redis): SessionCommands {
  redis.defineCommand('sessionCreate', { numberOfKeys: 3, lua: SESSION_CREATE_LUA });
  redis.defineCommand('sessionUse', { numberOfKeys: 1, lua: SESSION_USE_LUA });
  redis.defineCommand('sessionEnd', { numberOfKeys: 1, lua: SESSION_END_LUA });
  redis.defineCommand('sessionEndAll', { numberOfKeys: 2, lua: SESSION_REPLACE_ALL_LUA });
  redis.defineCommand('sessionRotate', { numberOfKeys: 4, lua: SESSION_REPLACE_ALL_LUA });
  return redis as unknown as SessionCommands;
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

export function createSessionStore(deps: {
  redis: Redis;
  hmacKey: string;
  idleSeconds: number;
  absoluteSeconds: number;
  now: () => Date;
}): SessionStore {
  const { redis, hmacKey } = deps;
  const commands = defineSessionCommands(redis);
  const idleMs = deps.idleSeconds * MS;
  const absoluteMs = deps.absoluteSeconds * MS;
  const ttlSeconds = deps.absoluteSeconds + CLEAN_UP_SECONDS;

  const keyedHash = (value: string): string =>
    createHmac('sha256', hmacKey).update(value).digest('hex');
  const sessionKey = (token: string): string => `sess:${keyedHash(`session:${token}`)}`;
  const accountKey = (accountId: string): string =>
    `sess:acct:${keyedHash(`account:${accountId}`)}`;
  const generationKey = (accountId: string): string =>
    `sess:gen:${keyedHash(`account:${accountId}`)}`;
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
      const result = await commands.sessionCreate(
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
      if (!SESSION_TOKEN_PATTERN.test(token)) return undefined;
      const key = sessionKey(token);
      const result = await commands.sessionUse(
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
      if (!SESSION_TOKEN_PATTERN.test(token)) return false;
      const key = sessionKey(token);
      const accountId = await commands.sessionEnd(key);
      if (accountId === null) return false;
      await forget(text(accountId), key);
      return true;
    },

    async endAll(accountId) {
      await commands.sessionEndAll(accountKey(accountId), generationKey(accountId), ttlSeconds);
    },

    async rotate(current, currentToken) {
      const token = newToken();
      const result = await commands.sessionRotate(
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
