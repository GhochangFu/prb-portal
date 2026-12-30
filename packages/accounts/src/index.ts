// The candidate accounts (R1-06): the rules of the name, the date of birth, the password and the
// login text, the registration number, the Argon2id password hash, the account store and the
// recipient directories.
export { AccountRuleError } from './errors.js';
export type { AccountRuleCode } from './errors.js';
export { normalizeName } from './rules/name.js';
export { checkDateOfBirth } from './rules/date-of-birth.js';
export {
  PASSWORD_MAX,
  PASSWORD_MIN,
  checkPasswordRules,
  normalizePassword,
} from './rules/password.js';
export { loginText, parseLogin } from './rules/login.js';
export type { LoginId } from './rules/login.js';
export { REGISTRATION_NO_PATTERN, registrationNumber } from './registration-number.js';
export { hashPassword, needsRehash, verifyPassword } from './password-hash.js';
export type { Argon2Params } from './password-hash.js';
export {
  ACCOUNT_CONTACT_DATE_LIMIT,
  ACCOUNT_OBJECT_TYPE,
  AccountConflictError,
  AccountStoreError,
  accountHasEmail,
  accountHasMobile,
  accountContactsStatement,
  accountsBornOnStatement,
  findAccountById,
  findAccountContacts,
  findAccountByLogin,
  findAccountIdentities,
  findAccountsBornOn,
  insertAccount,
  updateContact,
  updateIdentity,
  updatePasswordHash,
} from './store.js';
export type {
  AccountContact,
  AccountContactKey,
  AccountIdentity,
  CandidateAccount,
  Identity,
} from './store.js';
export {
  endStaffLock,
  findAccountAccess,
  findStaffLock,
  holdAccountAccess,
  passwordEnded,
  sessionEnded,
  setStaffLock,
} from './staff-lock.js';
export type { AccountAccess, AccountStaffLock, StaffLock } from './staff-lock.js';
export { createAccountRecipientDirectory, createStoreRecipientDirectory } from './directory.js';
export {
  LOGIN_LIMIT_CLEAN_UP_SECONDS,
  LOGIN_LIMIT_UNLOCK_LUA,
  loginLimitAccountKey,
  loginLimitClaimKey,
  loginLimitMarkKey,
  loginLimitTtlSeconds,
} from './login-limit-keys.js';
export type { LoginLimitKeyDeps, LoginLimitScope } from './login-limit-keys.js';
export {
  LOGIN_TRUST_REVOKE_LUA,
  loginTrustAccountHash,
  loginTrustGenerationKey,
  loginTrustIndexKey,
  loginTrustPasswordHash,
  loginTrustRecordKey,
  loginTrustTtlSeconds,
} from './login-trust-keys.js';
export type { LoginTrustKeyDeps } from './login-trust-keys.js';
