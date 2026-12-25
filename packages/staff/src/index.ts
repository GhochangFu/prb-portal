// The staff accounts (R1-07): the permission catalogue and the decision function, RFC 6238, the
// encryption of the TOTP secret, the recovery codes, the rules, the first password and the
// password hasher.
export { StaffRuleError } from './errors.js';
export type { StaffRuleCode } from './errors.js';
export {
  GRANT_ROLES,
  IMPLIED_BY,
  PERMISSIONS,
  PRB_ADMIN_PERMISSIONS,
  STAFF_ROLES,
  allows,
  checkGrant,
  isPermissionCode,
  isStaffRole,
} from './catalogue.js';
export type {
  GrantRefusal,
  GrantScope,
  GrantView,
  PermissionCode,
  PermissionRule,
  ScopeKind,
  StaffRole,
  Target,
} from './catalogue.js';
export {
  TOTP_ISSUER,
  base32Decode,
  base32Encode,
  matchTotpStep,
  newTotpSecret,
  otpauthUri,
  totpCode,
  totpStepOf,
} from './totp.js';
export { decryptTotpSecret, encryptTotpSecret } from './secret-box.js';
export {
  RECOVERY_CODE_COUNT,
  newRecoveryCodes,
  normalizeRecoveryCode,
  recoveryCodeHash,
  recoveryCodeKey,
} from './recovery-codes.js';
export {
  STAFF_EMAIL_MAX,
  STAFF_NAME_MAX,
  STAFF_PASSWORD_MAX,
  STAFF_PASSWORD_MIN,
  checkStaffPassword,
  maskStaffEmail,
  normalizeStaffEmail,
  normalizeStaffName,
} from './rules.js';
export { FIRST_PASSWORD_ALPHABET, newFirstPassword } from './first-password.js';
export { createStaffPasswordHasher } from './password-hasher.js';
export type { StaffPasswordHasher } from './password-hasher.js';
export {
  loadArgon2Params,
  loadFirstPasswordTtlSeconds,
  loadStaffConfig,
  loadStaffLoginUnlockConfig,
} from './config.js';
export type { StaffConfig, StaffLoginUnlockConfig } from './config.js';
export {
  STAFF_OBJECT_TYPE,
  StaffConflictError,
  StaffStoreError,
  UNKNOWN_DRIVE_CONSTRAINT,
  activeGrants,
  activeGrantsOf,
  activeSuperAdmins,
  clearTotp,
  countActiveSuperAdmins,
  countUsableSuperAdmins,
  enableTotp,
  findGrant,
  findStaffByEmail,
  findStaffById,
  findStaffNames,
  findStaffRoleAndStatus,
  hasUnusedRecoveryCode,
  insertGrant,
  insertRecoveryCodes,
  insertStaffAccount,
  listStaff,
  lockSuperAdmins,
  revokeGrant,
  setTotpSecret,
  updateStaffPassword,
  updateStaffRole,
  updateStaffStatus,
  useRecoveryCode,
} from './store.js';
export type { PasswordKind, StaffAccount, StaffGrant, StaffStatus } from './store.js';
export { BOOTSTRAP_ACTION, StaffBootstrapError, bootstrapSuperAdmin } from './bootstrap.js';
export { StaffTotpResetError, TOTP_RESET_CLI_ACTION, resetSuperAdminTotp } from './totp-reset.js';
export type { StaffTotpResetCode } from './totp-reset.js';
export { runStaffCli } from './run-cli.js';
export type { StaffCliDeps, StaffCliIo } from './run-cli.js';
export {
  STAFF_LOGIN_LIMIT_PREFIX,
  STAFF_RESET_REQUEST_PREFIX,
  STAFF_RESET_VERIFY_PREFIX,
  STAFF_SECOND_FACTOR_PREFIX,
  createStaffLoginUnlock,
  staffAccountSubject,
  staffAttemptKey,
  staffEmailSubject,
} from './login-limit.js';
export type {
  StaffAttemptPrefix,
  StaffLoginLimitRedis,
  StaffLoginLimitSettings,
  StaffLoginUnlock,
} from './login-limit.js';
export { STAFF_LOGIN_TRUST_PREFIX, createStaffTrustRevoke } from './login-trust.js';
export type { StaffTrustRevoke } from './login-trust.js';
