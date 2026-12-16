// The trusted devices in Redis (R1-70). A device that signed in before has a trust: the login of
// that device skips the account lock of the login limit (R1-46), and no other check. The candidate
// runtime and the staff runtime each make 1 store with their own key prefix, HMAC key and
// settings. Redis holds only keyed hashes (HMAC-SHA256) of a token, an account ID and a stored
// password hash. A trust is not a session: no guard reads it.
import {
  LOGIN_TRUST_REVOKE_LUA,
  loginTrustAccountHash,
  loginTrustGenerationKey,
  loginTrustIndexKey,
  loginTrustPasswordHash,
  loginTrustRecordKey,
  loginTrustTtlSeconds,
} from '@prb/accounts';
import type { Redis } from 'ioredis';
import {
  LOGIN_TRUST_CHECK_LUA,
  LOGIN_TRUST_CREATE_LUA,
  LOGIN_TRUST_FAIL_LUA,
  LOGIN_TRUST_REVOKE_ONE_LUA,
} from './login-trust.scripts.js';
import { makeTrustValue } from './trust-cookie.js';

export interface LoginTrustDeps {
  redis: Redis;
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: 'login:trust:' | 'staff:trust:';
  lifeSeconds: number; // *LOGIN_TRUST_SECONDS
  maxDevices: number; // *LOGIN_TRUST_MAX_DEVICES
  maxFailures: number; // *LOGIN_MAX_FAILURES (the trusted-try limit, planner decision P7)
  windowSeconds: number; // *LOGIN_FAILURE_WINDOW_SECONDS
  now: () => Date;
}

// The account of a trust: its ID and its stored password hash now.
export interface TrustAccount {
  id: string;
  passwordHash: string;
}

export interface LoginTrust {
  // The trust generation of the account: a text, '0' when the key is not there. 1 GET.
  generation(accountId: string): Promise<string>;
  // A new trust with a full life. undefined: the generation is not the given generation now (a
  // revocation came after the read), and no record is made. replaces: the token of the trust
  // cookie of the request; its record is deleted only when it is a record of the same account.
  // Over the cap, the oldest records of the account are deleted. 1 Lua script.
  create(input: {
    account: TrustAccount;
    generation: string;
    replaces?: string;
  }): Promise<{ token: string; value: string } | undefined>;
  // true: the record of the token is there, is of this account, has the generation of the account
  // now, has the password hash of the account now, and now < endsAt. Read only. 1 Lua script
  // with 2 keys (the record and the generation), also when the result is false.
  check(token: string, account: TrustAccount): Promise<boolean>;
  // 1 wrong password with the trust. true: this call was the maxFailures-th in the window, and
  // the record is deleted. false: counted, or no record. 1 Lua script.
  fail(token: string, accountId: string): Promise<boolean>;
  // Ends all trusts of the account (LOGIN_TRUST_REVOKE_LUA). 1 Lua script, no key scan.
  revokeAll(accountId: string): Promise<void>;
  // Ends the trust of 1 device at the log out: the record of the token and its entry in the index,
  // only when the record is of this account. true: deleted. false: a record of another account or
  // no record, and no write. 1 Lua script.
  revoke(token: string, accountId: string): Promise<boolean>;
}

type ScriptArg = string | number;

// The commands that defineCommand adds to the Redis client.
interface TrustCommands {
  loginTrustCreate(...args: ScriptArg[]): Promise<unknown>;
  loginTrustCheck(...args: ScriptArg[]): Promise<unknown>;
  loginTrustFail(...args: ScriptArg[]): Promise<unknown>;
  loginTrustRevoke(...args: ScriptArg[]): Promise<unknown>;
  loginTrustRevokeOne(...args: ScriptArg[]): Promise<unknown>;
}

const MS = 1000;

function defineTrustCommands(redis: Redis): TrustCommands {
  redis.defineCommand('loginTrustCreate', { numberOfKeys: 4, lua: LOGIN_TRUST_CREATE_LUA });
  redis.defineCommand('loginTrustCheck', { numberOfKeys: 2, lua: LOGIN_TRUST_CHECK_LUA });
  redis.defineCommand('loginTrustFail', { numberOfKeys: 2, lua: LOGIN_TRUST_FAIL_LUA });
  redis.defineCommand('loginTrustRevoke', { numberOfKeys: 2, lua: LOGIN_TRUST_REVOKE_LUA });
  redis.defineCommand('loginTrustRevokeOne', { numberOfKeys: 2, lua: LOGIN_TRUST_REVOKE_ONE_LUA });
  return redis as unknown as TrustCommands;
}

// An unexpected result of a script. The message is a code.
function badResult(): Error {
  return new Error('unexpected_redis_result');
}

// A result 0 or 1 of a script as a boolean.
function flag(result: unknown): boolean {
  if (result !== 0 && result !== 1) throw badResult();
  return result === 1;
}

export function createLoginTrust(deps: LoginTrustDeps): LoginTrust {
  const { redis } = deps;
  const commands = defineTrustCommands(redis);
  const ttlSeconds = loginTrustTtlSeconds(deps.lifeSeconds);
  const nowMs = (): number => deps.now().getTime();

  return {
    async generation(accountId) {
      return (await redis.get(loginTrustGenerationKey(deps, accountId))) ?? '0';
    },

    async create(input) {
      const { account } = input;
      const made = makeTrustValue(deps.hmacKey);
      const record = loginTrustRecordKey(deps, made.token);
      const old = input.replaces === undefined ? record : loginTrustRecordKey(deps, input.replaces);
      const at = nowMs();
      const result = await commands.loginTrustCreate(
        record,
        loginTrustIndexKey(deps, account.id),
        loginTrustGenerationKey(deps, account.id),
        old,
        loginTrustAccountHash(deps, account.id),
        loginTrustPasswordHash(deps, account.id, account.passwordHash),
        input.generation,
        at,
        at + deps.lifeSeconds * MS,
        ttlSeconds,
        deps.maxDevices,
      );
      return flag(result) ? made : undefined;
    },

    async check(token, account) {
      const result = await commands.loginTrustCheck(
        loginTrustRecordKey(deps, token),
        loginTrustGenerationKey(deps, account.id),
        loginTrustAccountHash(deps, account.id),
        loginTrustPasswordHash(deps, account.id, account.passwordHash),
        nowMs(),
      );
      return flag(result);
    },

    async fail(token, accountId) {
      const result = await commands.loginTrustFail(
        loginTrustRecordKey(deps, token),
        loginTrustIndexKey(deps, accountId),
        nowMs(),
        deps.windowSeconds * MS,
        deps.maxFailures,
      );
      return flag(result);
    },

    async revokeAll(accountId) {
      const result = await commands.loginTrustRevoke(
        loginTrustIndexKey(deps, accountId),
        loginTrustGenerationKey(deps, accountId),
        ttlSeconds,
      );
      if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < 0) {
        throw badResult();
      }
    },

    async revoke(token, accountId) {
      const result = await commands.loginTrustRevokeOne(
        loginTrustRecordKey(deps, token),
        loginTrustIndexKey(deps, accountId),
        loginTrustAccountHash(deps, accountId),
      );
      return flag(result);
    },
  };
}
