// The trusted devices of the staff login in Redis (R1-70): the key prefix of the API store, in 1
// place for the API and the break-glass command reset-super-admin-2fa. The key names and the
// revoke script are in @prb/accounts (login-trust-keys.ts).
export const STAFF_LOGIN_TRUST_PREFIX = 'staff:trust:';
