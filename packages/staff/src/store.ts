// The staff store: the reads and the writes of staff_account, staff_permission_grant and
// staff_recovery_code (design 10, 16). Only this package has SQL for these tables. Each statement
// uses parameters. Each write runs in the transaction of withAudit of the caller; the audit
// trigger writes a marker in place of password_hash, totp_secret_enc and code_hash. An error of a
// constraint or of a value can hold values of the row (the detail of PostgreSQL), so this module
// never gives such an error to the caller: it gives StaffConflictError or StaffStoreError, with no
// value.
import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import type { GrantScope, StaffRole } from './catalogue.js';

// The objectType of the audit rows of an account (the name of its table). The other packages use
// this constant.
export const STAFF_OBJECT_TYPE = 'staff_account';

export type StaffStatus = 'active' | 'disabled';

export interface StaffAccount {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
  passwordHash: string;
  passwordMustChange: boolean;
  // The end of a system-made first password (a one-time password, design §16). null when the
  // person chose the password.
  firstPasswordExpiresAt: Date | null;
  totpSecretEnc: string | null;
  totpEnabledAt: Date | null;
}

export interface StaffGrant extends GrantScope {
  id: string;
  accountId: string;
  code: string;
  grantedAt: Date;
  revokedAt: Date | null;
}

// A unique key refused the write: SQLSTATE 23505 of staff_account_email_key ('email') or of
// staff_permission_grant_active_key ('grant'). The message is 'staff_conflict'. It holds no value.
export class StaffConflictError extends Error {
  readonly kind: 'email' | 'grant';

  constructor(kind: 'email' | 'grant') {
    super('staff_conflict');
    this.name = 'StaffConflictError';
    this.kind = kind;
  }
}

// The database refused a value of the row (SQLSTATE class 22 or 23, not a conflict above). The
// message is 'staff_write_refused'. It holds only the SQLSTATE and the constraint name, never the
// message or the detail of PostgreSQL.
export class StaffStoreError extends Error {
  readonly sqlState: string;
  readonly constraint: string | undefined;

  constructor(sqlState: string, constraint: string | undefined) {
    super('staff_write_refused');
    this.name = 'StaffStoreError';
    this.sqlState = sqlState;
    this.constraint = constraint;
  }
}

// The constraint of SQLSTATE 23503 when the drive of a grant is not in drive_database.
export const UNKNOWN_DRIVE_CONSTRAINT = 'staff_permission_grant_drive_code_fkey';

// The key of the advisory lock of the changes of the super admins (P9). 7262 to 7264 are in use.
const SUPER_ADMIN_LOCK = 7265;

type Db = Kysely<unknown> | Transaction<unknown>;

interface AccountRow {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  status: StaffStatus;
  password_hash: string;
  password_must_change: boolean;
  first_password_expires_at: Date | null;
  totp_secret_enc: string | null;
  totp_enabled_at: Date | null;
}

interface GrantRow {
  id: string;
  account_id: string;
  code: string;
  drive_code: string | null;
  board_code: string | null;
  venue_code: string | null;
  granted_at: Date;
  revoked_at: Date | null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFLICT_KEYS: Readonly<Record<string, 'email' | 'grant'>> = {
  staff_account_email_key: 'email',
  staff_permission_grant_active_key: 'grant',
  staff_permission_grant_all_key: 'grant',
};

const ACCOUNT_COLUMNS = sql`id::text as id, email, name, role, status, password_hash,
  password_must_change, first_password_expires_at, totp_secret_enc, totp_enabled_at`;
const GRANT_COLUMNS = sql`id::text as id, account_id::text as account_id, code, drive_code,
  board_code, venue_code, granted_at, revoked_at`;

function toAccount(row: AccountRow): StaffAccount {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    passwordHash: row.password_hash,
    passwordMustChange: row.password_must_change,
    firstPasswordExpiresAt: row.first_password_expires_at,
    totpSecretEnc: row.totp_secret_enc,
    totpEnabledAt: row.totp_enabled_at,
  };
}

function toGrant(row: GrantRow): StaffGrant {
  return {
    id: row.id,
    accountId: row.account_id,
    code: row.code,
    driveCode: row.drive_code,
    boardCode: row.board_code,
    venueCode: row.venue_code,
    grantedAt: row.granted_at,
    revokedAt: row.revoked_at,
  };
}

function textField(error: object, key: string): string | undefined {
  const value: unknown = (error as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

// The error to give for an error of a write. A unique key of the e-mail or of an active grant
// gives StaffConflictError. Another error of class 22 (a bad value) or 23 (a constraint) gives
// StaffStoreError. Each other error (for example no connection) is given as it is: it holds no
// value of the row.
function writeError(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return error;
  const code = textField(error, 'code');
  if (code === undefined || !/^2[23][0-9A-Z]{3}$/.test(code)) return error;
  const constraint = textField(error, 'constraint');
  const kind = constraint === undefined ? undefined : CONFLICT_KEYS[constraint];
  if (code === '23505' && kind !== undefined) return new StaffConflictError(kind);
  return new StaffStoreError(code, constraint);
}

async function write<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw writeError(error);
  }
}

async function changedOne(
  trx: Transaction<unknown>,
  statement: RawBuilder<{ id: string }>,
): Promise<boolean> {
  const result = await write(() => statement.execute(trx));
  return result.rows.length === 1;
}

async function findAccount(db: Db, where: RawBuilder<unknown>): Promise<StaffAccount | undefined> {
  const result = await sql<AccountRow>`select ${ACCOUNT_COLUMNS} from public.staff_account
    where ${where}`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : toAccount(row);
}

// Not a UUID: undefined.
export async function findStaffById(db: Db, id: string): Promise<StaffAccount | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  return findAccount(db, sql`id = ${id}::uuid`);
}

// The name of each account of the list, by its ID (lower case), also of a disabled account. An ID
// with no account, or a text that is not a UUID, has no entry.
export async function findStaffNames(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const valid = [...new Set(ids.filter((id) => UUID_PATTERN.test(id)))];
  if (valid.length === 0) return new Map();
  const result = await sql<{ id: string; name: string }>`select id::text as id, name
    from public.staff_account where id = any(${valid}::uuid[])`.execute(db);
  return new Map(result.rows.map((row) => [row.id, row.name]));
}

// Only the role and the status: the login prb_recorder can read no other column (R1-108). Not a
// UUID: undefined.
export async function findStaffRoleAndStatus(
  db: Db,
  id: string,
): Promise<Pick<StaffAccount, 'id' | 'role' | 'status'> | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<Pick<StaffAccount, 'id' | 'role' | 'status'>>`select id::text as id,
      role, status
    from public.staff_account where id = ${id}::uuid`.execute(db);
  return result.rows[0];
}

// The persons who get the alerts of a drive configuration (R1-108).
export async function activeSuperAdmins(db: Db): Promise<Pick<StaffAccount, 'id' | 'email'>[]> {
  const role: StaffRole = 'super_admin';
  const status: StaffStatus = 'active';
  const result = await sql<Pick<StaffAccount, 'id' | 'email'>>`select id::text as id, email
    from public.staff_account where role = ${role} and status = ${status} order by id`.execute(db);
  return result.rows;
}

// email is the normal form (normalizeStaffEmail): lower case. Only 1 active account has the
// e-mail, but disabled accounts can have it too: the active account comes first, then the newest
// disabled account.
export async function findStaffByEmail(db: Db, email: string): Promise<StaffAccount | undefined> {
  const status: StaffStatus = 'active';
  return findAccount(
    db,
    sql`lower(email) = ${email} order by (status = ${status}) desc, created_at desc, id limit 1`,
  );
}

export async function listStaff(db: Db): Promise<StaffAccount[]> {
  const result = await sql<AccountRow>`select ${ACCOUNT_COLUMNS} from public.staff_account
    order by lower(email), id`.execute(db);
  return result.rows.map(toAccount);
}

async function findGrants(db: Db, where: RawBuilder<unknown>): Promise<StaffGrant[]> {
  const result = await sql<GrantRow>`select ${GRANT_COLUMNS} from public.staff_permission_grant
    where ${where} order by granted_at, id`.execute(db);
  return result.rows.map(toGrant);
}

// The active grants of the account (revoked_at is null).
export async function activeGrantsOf(db: Db, accountId: string): Promise<StaffGrant[]> {
  if (!UUID_PATTERN.test(accountId)) return [];
  return findGrants(db, sql`account_id = ${accountId}::uuid and revoked_at is null`);
}

// The active grants of all accounts.
export async function activeGrants(db: Db): Promise<StaffGrant[]> {
  return findGrants(db, sql`revoked_at is null`);
}

export async function findGrant(db: Db, grantId: string): Promise<StaffGrant | undefined> {
  if (!UUID_PATTERN.test(grantId)) return undefined;
  const rows = await findGrants(db, sql`id = ${grantId}::uuid`);
  return rows[0];
}

// The first statement of each transaction that changes the status or the role of an account, or
// that adds the first super admin (P9): 1 writer at a time. The lock ends with the transaction.
export async function lockSuperAdmins(trx: Transaction<unknown>): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${SUPER_ADMIN_LOCK}::int4, 1)`.execute(trx);
}

// The active super admins that can log in: no first password, or a first password that has not
// ended at now (design §16: a first password is a one-time password).
export async function countUsableSuperAdmins(
  trx: Transaction<unknown>,
  now: Date,
): Promise<number> {
  const role: StaffRole = 'super_admin';
  const status: StaffStatus = 'active';
  const result = await sql<{ n: number }>`select count(*)::int as n from public.staff_account
    where role = ${role} and status = ${status}
      and (first_password_expires_at is null or first_password_expires_at > ${now})`.execute(trx);
  return result.rows[0]?.n ?? 0;
}

// Call it inside withAudit. Disables each active super admin whose first password ended at or
// before now: such an account can never log in again. Returns the number of changed rows.
export async function disableExpiredSuperAdmins(
  trx: Transaction<unknown>,
  now: Date,
): Promise<number> {
  const role: StaffRole = 'super_admin';
  const from: StaffStatus = 'active';
  const to: StaffStatus = 'disabled';
  const result = await write(() =>
    sql<{ id: string }>`update public.staff_account set status = ${to}, updated_at = ${now}
      where role = ${role} and status = ${from} and first_password_expires_at <= ${now}
      returning id::text as id`.execute(trx),
  );
  return result.rows.length;
}

export async function countActiveSuperAdmins(trx: Transaction<unknown>): Promise<number> {
  const role: StaffRole = 'super_admin';
  const status: StaffStatus = 'active';
  const result = await sql<{ n: number }>`select count(*)::int as n from public.staff_account
    where role = ${role} and status = ${status}`.execute(trx);
  return result.rows[0]?.n ?? 0;
}

// Call it inside withAudit. The new account is active and must change its password: the password
// is a first password that ends at firstPasswordExpiresAt. created_at and updated_at are now.
// Throws StaffConflictError ('email').
export async function insertStaffAccount(
  trx: Transaction<unknown>,
  input: {
    id: string;
    email: string;
    name: string;
    role: StaffRole;
    passwordHash: string;
    firstPasswordExpiresAt: Date;
    now: Date;
  },
): Promise<StaffAccount> {
  const status: StaffStatus = 'active';
  const result = await write(() =>
    sql<AccountRow>`insert into public.staff_account (id, email, name, role, status,
      password_hash, password_must_change, first_password_expires_at, totp_secret_enc,
      totp_enabled_at, created_at, updated_at)
    values (${input.id}::uuid, ${input.email}, ${input.name}, ${input.role}, ${status},
      ${input.passwordHash}, true, ${input.firstPasswordExpiresAt}, null, null, ${input.now},
      ${input.now})
    returning ${ACCOUNT_COLUMNS}`.execute(trx),
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('staff_insert_failed');
  return toAccount(row);
}

// Call it inside withAudit. Changes the status only when the stored status is `from`. Returns true
// when 1 row changed.
export async function updateStaffStatus(
  trx: Transaction<unknown>,
  input: { id: string; from: StaffStatus; to: StaffStatus; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  return changedOne(
    trx,
    sql<{ id: string }>`update public.staff_account
      set status = ${input.to}, updated_at = ${input.now}
      where id = ${input.id}::uuid and status = ${input.from}
      returning id::text as id`,
  );
}

// Call it inside withAudit. Changes the role only when the stored role is `from`. Returns true
// when 1 row changed.
export async function updateStaffRole(
  trx: Transaction<unknown>,
  input: { id: string; from: StaffRole; to: StaffRole; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  return changedOne(
    trx,
    sql<{ id: string }>`update public.staff_account
      set role = ${input.to}, updated_at = ${input.now}
      where id = ${input.id}::uuid and role = ${input.from}
      returning id::text as id`,
  );
}

// The kind of a new password: a first password with its end (true), a password that the person
// chose (false: no end), or the same kind as before ('keep', a rehash).
export type PasswordKind =
  | { mustChange: true; firstPasswordExpiresAt: Date }
  | { mustChange: false }
  | { mustChange: 'keep' };

// Call it inside withAudit. Changes the hash only when the stored hash is expectedHash and the
// status is active (a disable after the check changes nothing). mustChange
// 'keep' (a rehash) does not change password_must_change and first_password_expires_at. Returns
// true when 1 row changed.
export async function updateStaffPassword(
  trx: Transaction<unknown>,
  input: {
    id: string;
    passwordHash: string;
    expectedHash: string;
    now: Date;
  } & PasswordKind,
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  let mustChange: RawBuilder<unknown>;
  if (input.mustChange === 'keep') mustChange = sql``;
  else if (input.mustChange) {
    mustChange = sql`, password_must_change = true,
      first_password_expires_at = ${input.firstPasswordExpiresAt}`;
  } else {
    mustChange = sql`, password_must_change = false, first_password_expires_at = null`;
  }
  return changedOne(
    trx,
    sql<{ id: string }>`update public.staff_account
      set password_hash = ${input.passwordHash}, updated_at = ${input.now}${mustChange}
      where id = ${input.id}::uuid and password_hash = ${input.expectedHash}
        and status = 'active'
      returning id::text as id`,
  );
}

// Call it inside withAudit. Sets the encrypted TOTP secret only when the second factor is not
// enabled (totp_enabled_at is null). Returns true when 1 row changed.
export async function setTotpSecret(
  trx: Transaction<unknown>,
  input: { id: string; totpSecretEnc: string; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  return changedOne(
    trx,
    sql<{ id: string }>`update public.staff_account
      set totp_secret_enc = ${input.totpSecretEnc}, updated_at = ${input.now}
      where id = ${input.id}::uuid and totp_enabled_at is null
      returning id::text as id`,
  );
}

// Call it inside withAudit. totp_enabled_at = now, only when it is null and the stored secret is
// expectedSecretEnc. Returns true when 1 row changed.
export async function enableTotp(
  trx: Transaction<unknown>,
  input: { id: string; expectedSecretEnc: string; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  return changedOne(
    trx,
    sql<{ id: string }>`update public.staff_account
      set totp_enabled_at = ${input.now}, updated_at = ${input.now}
      where id = ${input.id}::uuid and totp_enabled_at is null
        and totp_secret_enc = ${input.expectedSecretEnc}
      returning id::text as id`,
  );
}

// Call it inside withAudit. Removes the TOTP secret (totp_secret_enc and totp_enabled_at null) and
// sets used_at = now for each recovery code of the account with used_at null. The rows of the
// codes stay: prb_app cannot remove a row. Returns true when the account row changed.
export async function clearTotp(
  trx: Transaction<unknown>,
  input: { id: string; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  const changed = await changedOne(
    trx,
    sql<{ id: string }>`update public.staff_account
      set totp_secret_enc = null, totp_enabled_at = null, updated_at = ${input.now}
      where id = ${input.id}::uuid
      returning id::text as id`,
  );
  if (!changed) return false;
  await write(() =>
    sql`update public.staff_recovery_code set used_at = ${input.now}
      where account_id = ${input.id}::uuid and used_at is null`.execute(trx),
  );
  return true;
}

// Call it inside withAudit. 1 row for each hash (recoveryCodeHash), each with a new random id.
export async function insertRecoveryCodes(
  trx: Transaction<unknown>,
  input: { accountId: string; hashes: readonly string[]; now: Date },
): Promise<void> {
  if (input.hashes.length === 0) return;
  const rows = input.hashes.map(
    (hash) => sql`(${randomUUID()}::uuid, ${input.accountId}::uuid, ${hash}, ${input.now}, null)`,
  );
  await write(() =>
    sql`insert into public.staff_recovery_code (id, account_id, code_hash, created_at, used_at)
      values ${sql.join(rows)}`.execute(trx),
  );
}

// True when the account has an unused code with the hash. Only a read: the use is
// useRecoveryCode, which checks used_at again under the row lock.
export async function hasUnusedRecoveryCode(
  db: Db,
  input: { accountId: string; codeHash: string },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.accountId)) return false;
  const result = await sql<{ id: string }>`select id::text as id from public.staff_recovery_code
    where account_id = ${input.accountId}::uuid and code_hash = ${input.codeHash}
      and used_at is null`.execute(db);
  return result.rows.length > 0;
}

// Call it inside withAudit. Marks the unused code of the account as used. Returns true when 1 row
// changed: of 2 calls at the same time, only 1 gives true (the second waits for the row lock and
// then sees used_at).
export async function useRecoveryCode(
  trx: Transaction<unknown>,
  input: { accountId: string; codeHash: string; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.accountId)) return false;
  const result = await write(() =>
    sql<{ id: string }>`update public.staff_recovery_code set used_at = ${input.now}
      where account_id = ${input.accountId}::uuid and code_hash = ${input.codeHash}
        and used_at is null
      returning id::text as id`.execute(trx),
  );
  return result.rows.length > 0;
}

// Call it inside withAudit. granted_at is now. Throws StaffConflictError ('grant') for a second
// active grant with the same code and scope, and StaffStoreError (23503 with
// UNKNOWN_DRIVE_CONSTRAINT) for a drive that is not in drive_database.
export async function insertGrant(
  trx: Transaction<unknown>,
  input: GrantScope & { id: string; accountId: string; code: string; now: Date },
): Promise<StaffGrant> {
  const result = await write(() =>
    sql<GrantRow>`insert into public.staff_permission_grant (id, account_id, code, drive_code,
      board_code, venue_code, granted_at, revoked_at)
    values (${input.id}::uuid, ${input.accountId}::uuid, ${input.code}, ${input.driveCode},
      ${input.boardCode}, ${input.venueCode}, ${input.now}, null)
    returning ${GRANT_COLUMNS}`.execute(trx),
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('staff_grant_insert_failed');
  return toGrant(row);
}

// Call it inside withAudit. revoked_at = now where the id, the account and revoked_at is null. The
// row stays. Returns true when 1 row changed.
export async function revokeGrant(
  trx: Transaction<unknown>,
  input: { id: string; accountId: string; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id) || !UUID_PATTERN.test(input.accountId)) return false;
  return changedOne(
    trx,
    sql<{ id: string }>`update public.staff_permission_grant set revoked_at = ${input.now}
      where id = ${input.id}::uuid and account_id = ${input.accountId}::uuid
        and revoked_at is null
      returning id::text as id`,
  );
}
