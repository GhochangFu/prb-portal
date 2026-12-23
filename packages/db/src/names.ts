// Patterns for every name that can become an SQL name. A name goes into SQL only after its check
// here, and only through `sql.id(...)` or `sql.lit(...)` (design §16).
import { InvalidDriveCodeError } from './errors.js';

export const DRIVE_CODE_PATTERN = /^[a-z][a-z0-9_]{0,52}$/;
export const VIEW_COLUMN_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;
export const DRIVE_COLUMN_PATTERN = /^x_[a-z][a-z0-9_]{0,60}$/;
export const MIGRATION_NAME_PATTERN = /^[0-9]{4}_[a-z0-9_]+$/;

export function driveDatabaseName(code: string): string {
  if (!DRIVE_CODE_PATTERN.test(code)) throw new InvalidDriveCodeError();
  return `prb_drive_${code}`;
}

// The drive migration file of the login prb_admin (R1-117, audit-triggers.ts). It is here because
// the drive connections of the API use it, and that entry has no migration code.
export const ADMIN_LOGIN_DRIVE_MIGRATION = '0032_admin_drive_login';
