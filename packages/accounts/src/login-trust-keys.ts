// The Redis key names of the trusted devices (R1-70) and the script that ends all trusts of an
// account, in 1 place for the API (the candidate and the staff login) and the break-glass command
// of @prb/staff. Each name is a prefix and a keyed hash (HMAC-SHA256): Redis never holds a token, a
// cookie value, a login text, an IP address or an account ID.
//
// For a prefix <p>, a token t and an account ID id (h = hex HMAC-SHA256 with the HMAC key):
// - <p><h(token)>: the record of 1 trust (a hash: acct, pw, gen, createdAt, endsAt, fails, failAt);
// - <p>a:<h(account)>: the index of the records of the account (a sorted set, score createdAt);
// - <p>g:<h(account)>: the trust generation of the account (a number text; no key is '0').
import { createHmac } from 'node:crypto';
import { LOGIN_LIMIT_CLEAN_UP_SECONDS } from './login-limit-keys.js';

export interface LoginTrustKeyDeps {
  hmacKey: string; // SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY
  prefix: string; // login:trust: or staff:trust:
}

function hashOf(hmacKey: string, text: string): string {
  return createHmac('sha256', hmacKey).update(text).digest('hex');
}

// The keyed hash of an account ID: the field acct of a record, and the end of the index key and
// of the generation key.
export function loginTrustAccountHash(deps: LoginTrustKeyDeps, accountId: string): string {
  return hashOf(deps.hmacKey, `login-trust:account:${accountId}`);
}

export function loginTrustRecordKey(deps: LoginTrustKeyDeps, token: string): string {
  return `${deps.prefix}${hashOf(deps.hmacKey, `login-trust:token:${token}`)}`;
}

export function loginTrustIndexKey(deps: LoginTrustKeyDeps, accountId: string): string {
  return `${deps.prefix}a:${loginTrustAccountHash(deps, accountId)}`;
}

export function loginTrustGenerationKey(deps: LoginTrustKeyDeps, accountId: string): string {
  return `${deps.prefix}g:${loginTrustAccountHash(deps, accountId)}`;
}

// The keyed hash of the stored password hash of the account: the field pw of a record. A new
// stored hash ends each trust of the account (reading 11).
export function loginTrustPasswordHash(
  deps: LoginTrustKeyDeps,
  accountId: string,
  passwordHash: string,
): string {
  const text = JSON.stringify([accountId, passwordHash]);
  return hashOf(deps.hmacKey, `login-trust:password:${text}`);
}

// The life of the keys of a trust: the life of the trust and the clean-up time. Only for the
// clean-up: the clock of the service decides the end of a trust.
export function loginTrustTtlSeconds(lifeSeconds: number): number {
  return lifeSeconds + LOGIN_LIMIT_CLEAN_UP_SECONDS;
}

// Ends all trusts of an account, with no key scan: each record of the index and the index are
// deleted, and the generation + 1 (a create that read the old generation makes no record). The
// generation key gets the TTL, so that it never ends before a record of its account. Result: the
// number of deleted records.
export const LOGIN_TRUST_REVOKE_LUA = `
-- KEYS: 1 index, 2 generation
-- ARGV: 1 TTL s
local members = redis.call('ZRANGE', KEYS[1], 0, -1)
local deleted = 0
for _, key in ipairs(members) do
  deleted = deleted + redis.call('DEL', key)
end
redis.call('DEL', KEYS[1])
redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[1]))
return deleted
`;
