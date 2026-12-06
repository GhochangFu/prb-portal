// Error classes of the database platform. A message holds only the code, the drive code and the
// migration name. It never holds a URL, a password or a PostgreSQL connection text (design §16),
// and no class keeps a `cause`.

export type DbErrorCode =
  | 'not_migration_login'
  | 'migration_changed'
  | 'migration_missing'
  | 'migration_order'
  | 'migration_failed'
  | 'migration_not_transactional'
  | 'invalid_drive_code'
  | 'drive_exists'
  | 'drive_migration_failed'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'drive_unavailable'
  | 'lock_timeout'
  | 'invalid_view_column'
  | 'view_column_conflict'
  | 'invalid_drive_column'
  | 'drive_column_exists'
  | 'audit_trigger_disabled';

export type MigrationErrorCode = Extract<
  DbErrorCode,
  | 'not_migration_login'
  | 'migration_changed'
  | 'migration_missing'
  | 'migration_order'
  | 'migration_failed'
  | 'migration_not_transactional'
  | 'lock_timeout'
  | 'audit_trigger_disabled'
>;

export class DbPlatformError extends Error {
  readonly code: DbErrorCode;

  constructor(code: DbErrorCode, message: string = code) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export interface MigrationErrorFields {
  migration?: string;
  sqlState?: string;
  // The message text of PostgreSQL only.
  detail?: string;
}

export class MigrationError extends DbPlatformError {
  declare readonly code: MigrationErrorCode;
  readonly migration?: string;
  readonly sqlState?: string;
  readonly detail?: string;

  constructor(code: MigrationErrorCode, fields: MigrationErrorFields = {}) {
    super(code, describe(code, fields.migration, fields.sqlState));
    if (fields.migration !== undefined) this.migration = fields.migration;
    if (fields.sqlState !== undefined) this.sqlState = fields.sqlState;
    if (fields.detail !== undefined) this.detail = fields.detail;
  }
}

function describe(code: string, migration?: string, sqlState?: string): string {
  let text = code;
  if (migration !== undefined) text += `: ${migration}`;
  if (sqlState !== undefined) text += ` (SQLSTATE ${sqlState})`;
  return text;
}

function withDrive(code: string, driveCode: string | undefined): string {
  return driveCode === undefined ? code : `${code}: ${driveCode}`;
}

// The message does not repeat the code: it is input from a user.
export class InvalidDriveCodeError extends DbPlatformError {
  constructor() {
    super('invalid_drive_code');
  }
}

export class DriveExistsError extends DbPlatformError {
  constructor(driveCode?: string) {
    super('drive_exists', withDrive('drive_exists', driveCode));
  }
}

export class DriveCreationError extends DbPlatformError {
  readonly migration?: string;
  readonly sqlState?: string;

  constructor(driveCode?: string, fields: { migration?: string; sqlState?: string } = {}) {
    super(
      'drive_migration_failed',
      describe(withDrive('drive_migration_failed', driveCode), fields.migration, fields.sqlState),
    );
    if (fields.migration !== undefined) this.migration = fields.migration;
    if (fields.sqlState !== undefined) this.sqlState = fields.sqlState;
  }
}

export class DriveNotFoundError extends DbPlatformError {
  constructor(driveCode?: string) {
    super('drive_not_found', withDrive('drive_not_found', driveCode));
  }
}

export class DriveNotReadyError extends DbPlatformError {
  constructor(driveCode?: string) {
    super('drive_not_ready', withDrive('drive_not_ready', driveCode));
  }
}

export class DriveUnavailableError extends DbPlatformError {
  constructor(driveCode?: string) {
    super('drive_unavailable', withDrive('drive_unavailable', driveCode));
  }
}

// Code: 'invalid_view_column' or 'view_column_conflict'.
export class FlatViewError extends DbPlatformError {}

// Code: 'invalid_drive_column' or 'drive_column_exists'.
export class DriveColumnError extends DbPlatformError {}
