// The trusted devices of the staff login in Redis (R1-70): the key prefix of the API store and the
// end of all trusts of an account, in 1 place for the API and the break-glass command
// reset-super-admin-2fa. The key names and the revoke script are in @prb/accounts
// (login-trust-keys.ts): the command uses the same keys and script as the API. Redis holds only
// keyed hashes (HMAC-SHA256 with STAFF_SESSION_HMAC_KEY).
import {
  LOGIN_TRUST_REVOKE_LUA,
  loginTrustGenerationKey,
  loginTrustIndexKey,
  loginTrustTtlSeconds,
} from '@prb/accounts';
import type { StaffLoginLimitRedis } from './login-limit.js';

export const STAFF_LOGIN_TRUST_PREFIX = 'staff:trust:';

export interface StaffTrustRevoke {
  // Ends all trusts of the account: LOGIN_TRUST_REVOKE_LUA of @prb/accounts with the keys of the API.
  revokeAll(accountId: string): Promise<void>;
}

export function createStaffTrustRevoke(
  redis: Pick<StaffLoginLimitRedis, 'eval'>,
  settings: { hmacKey: string; trustSeconds: number }, // STAFF_SESSION_HMAC_KEY, STAFF_LOGIN_TRUST_SECONDS
): StaffTrustRevoke {
  const deps = { hmacKey: settings.hmacKey, prefix: STAFF_LOGIN_TRUST_PREFIX };
  return {
    async revokeAll(accountId) {
      const result = await redis.eval(
        LOGIN_TRUST_REVOKE_LUA,
        2,
        loginTrustIndexKey(deps, accountId),
        loginTrustGenerationKey(deps, accountId),
        loginTrustTtlSeconds(settings.trustSeconds),
      );
      if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < 0) {
        throw new Error('unexpected_redis_result');
      }
    },
  };
}
