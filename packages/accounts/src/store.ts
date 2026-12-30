// The account store: the reads and the writes of candidate_account (design 7, 16). Each statement
// uses parameters. Each write runs in the transaction of withAudit of the caller; the audit
// trigger writes a marker in place of password_hash. An error of a constraint or of a value can
// hold values of the row (the detail of PostgreSQL), so this module never gives such an error to
// the caller: it gives AccountConflictError or AccountStoreError, with no value.
import { randomUUID } from 'node:crypto';
import type { Channel } from '@prb/notify';
import { sql, type Kysely, type RawBuilder, type Transaction } from 'kysely';
import { registrationNumber } from './registration-number.js';
import type { LoginId } from './rules/login.js';
import type { AccountAccess } from './staff-lock.js';

export interface CandidateAccount {
  id: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  mobile: string;
  email: string;
  passwordHash: string;
  passwordChangedAt: Date;
  // R1-116: the staff lock. A code that checks passwordHash also uses passwordEnded(account).
  access: AccountAccess;
}

// A unique key refused the write (SQLSTATE 23505 of the key of mobile or of email). The message is
// 'account_conflict'. It holds no value.
export class AccountConflictError extends Error {
  readonly field: 'mobile' | 'email';

  constructor(field: 'mobile' | 'email') {
    super('account_conflict');
    this.name = 'AccountConflictError';
    this.field = field;
  }
}

// The database refused a value of the row (SQLSTATE class 22 or 23, not a conflict of mobile or
// email). The message is 'account_write_refused'. It holds only the SQLSTATE and the constraint
// name, never the message or the detail of PostgreSQL.
export class AccountStoreError extends Error {
  readonly sqlState: string;
  readonly constraint: string | undefined;

  constructor(sqlState: string, constraint: string | undefined) {
    super('account_write_refused');
    this.name = 'AccountStoreError';
    this.sqlState = sqlState;
    this.constraint = constraint;
  }
}

type Db = Kysely<unknown> | Transaction<unknown>;

interface AccountRow {
  id: string;
  registration_no: string;
  name: string;
  date_of_birth: string;
  mobile: string;
  email: string;
  password_hash: string;
  password_changed_at: Date;
  staff_locked: boolean;
  staff_access_ended_at: Date | null;
  staff_password_ended: boolean;
}

// The objectType of the audit rows of an account (the name of its table). Only this package names
// the table: the other packages use this constant.
export const ACCOUNT_OBJECT_TYPE = 'candidate_account';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFLICT_KEYS: Readonly<Record<string, 'mobile' | 'email'>> = {
  candidate_account_mobile_key: 'mobile',
  candidate_account_email_key: 'email',
};

const COLUMNS = sql`id::text as id, registration_no, name,
  pg_catalog.to_char(date_of_birth, 'YYYY-MM-DD') as date_of_birth, mobile, email, password_hash,
  password_changed_at, staff_locked_at is not null as staff_locked, staff_access_ended_at,
  coalesce(password_changed_at <= staff_access_ended_at, false) as staff_password_ended`;

function toAccount(row: AccountRow): CandidateAccount {
  return {
    id: row.id,
    registrationNo: row.registration_no,
    name: row.name,
    dateOfBirth: row.date_of_birth,
    mobile: row.mobile,
    email: row.email,
    passwordHash: row.password_hash,
    passwordChangedAt: row.password_changed_at,
    access: {
      locked: row.staff_locked,
      endedAt: row.staff_access_ended_at,
      passwordEnded: row.staff_password_ended,
    },
  };
}

function textField(error: object, key: string): string | undefined {
  const value: unknown = (error as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

// The error to give for an error of a write. A unique key of mobile or email gives
// AccountConflictError. Another error of class 22 (a bad value) or 23 (a constraint) gives
// AccountStoreError. Each other error (for example no connection) is given as it is: it holds no
// value of the row.
function writeError(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return error;
  const code = textField(error, 'code');
  if (code === undefined || !/^2[23][0-9A-Z]{3}$/.test(code)) return error;
  const constraint = textField(error, 'constraint');
  const field = constraint === undefined ? undefined : CONFLICT_KEYS[constraint];
  if (code === '23505' && field !== undefined) return new AccountConflictError(field);
  return new AccountStoreError(code, constraint);
}

async function write<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw writeError(error);
  }
}

async function findOne(db: Db, where: RawBuilder<unknown>): Promise<CandidateAccount | undefined> {
  const result = await sql<AccountRow>`select ${COLUMNS} from public.candidate_account
    where ${where}`.execute(db);
  const row = result.rows[0];
  return row === undefined ? undefined : toAccount(row);
}

export async function findAccountById(db: Db, id: string): Promise<CandidateAccount | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  return findOne(db, sql`id = ${id}::uuid`);
}

export async function findAccountByLogin(
  db: Db,
  login: LoginId,
): Promise<CandidateAccount | undefined> {
  return login.kind === 'mobile'
    ? findOne(db, sql`mobile = ${login.mobile}`)
    : findOne(db, sql`registration_no = ${login.registrationNo}`);
}

async function exists(db: Db, where: RawBuilder<unknown>): Promise<boolean> {
  const result = await sql<{ found: boolean }>`select exists (
    select 1 from public.candidate_account where ${where}) as found`.execute(db);
  return result.rows[0]?.found === true;
}

export async function accountHasMobile(db: Db, mobile: string): Promise<boolean> {
  return exists(db, sql`mobile = ${mobile}`);
}

export async function accountHasEmail(db: Db, email: string): Promise<boolean> {
  return exists(db, sql`email = ${email}`);
}

// The identity of an account for the duplicate check (R1-08): no mobile, no e-mail, no hash.
export interface AccountIdentity {
  id: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  registeredAt: Date; // created_at
}

export interface AccountIdentityRow {
  id: string;
  registration_no: string;
  name: string;
  date_of_birth: string;
  registered_at: Date;
}

const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

const IDENTITY_COLUMNS = sql`id::text as id, registration_no, name,
  pg_catalog.to_char(date_of_birth, 'YYYY-MM-DD') as date_of_birth, created_at as registered_at`;

function toIdentity(row: AccountIdentityRow): AccountIdentity {
  return {
    id: row.id,
    registrationNo: row.registration_no,
    name: row.name,
    dateOfBirth: row.date_of_birth,
    registeredAt: row.registered_at,
  };
}

// The statement of findAccountsBornOn (a test reads its plan with EXPLAIN). It uses the index
// candidate_account_date_of_birth_idx.
export function accountsBornOnStatement(
  dateOfBirth: string,
  exceptId: string,
): RawBuilder<AccountIdentityRow> {
  return sql<AccountIdentityRow>`select ${IDENTITY_COLUMNS} from public.candidate_account
    where date_of_birth = ${dateOfBirth}::date and id <> ${exceptId}::uuid order by id`;
}

// The accounts with the date of birth, without the account exceptId, in the order of id. A date
// that is not YYYY-MM-DD, or an exceptId that is not a UUID: [].
export async function findAccountsBornOn(
  db: Db,
  dateOfBirth: string,
  exceptId: string,
): Promise<AccountIdentity[]> {
  if (!DATE_PATTERN.test(dateOfBirth) || !UUID_PATTERN.test(exceptId)) return [];
  const result = await accountsBornOnStatement(dateOfBirth, exceptId).execute(db);
  return result.rows.map(toIdentity);
}

// The accounts with the IDs, in the order of id. An ID that is not a UUID is ignored.
export async function findAccountIdentities(
  db: Db,
  ids: readonly string[],
): Promise<AccountIdentity[]> {
  const valid = ids.filter((id) => UUID_PATTERN.test(id));
  if (valid.length === 0) return [];
  const result = await sql<AccountIdentityRow>`select ${IDENTITY_COLUMNS}
    from public.candidate_account where id = any(${valid}::uuid[]) order by id`.execute(db);
  return result.rows.map(toIdentity);
}

// The account for the helpdesk (R1-25): the identity, the mobile number and the e-mail address.
// No password hash.
export interface AccountContact extends AccountIdentity {
  mobile: string;
  email: string;
}

export type AccountContactKey =
  | { by: 'id'; id: string }
  | { by: 'ids'; ids: readonly string[] }
  | { by: 'registrationNo'; registrationNo: string }
  | { by: 'mobile'; mobile: string }
  | { by: 'email'; email: string }
  | { by: 'dateOfBirth'; dateOfBirth: string; after?: string };

// The most rows of 1 read by date of birth (a date is shared by many accounts): 1 page. The next
// page is the read with `after` = the registration number of the last row of the page.
export const ACCOUNT_CONTACT_DATE_LIMIT = 1000;

interface AccountContactRow extends AccountIdentityRow {
  mobile: string;
  email: string;
}

const CONTACT_COLUMNS = sql`id::text as id, registration_no, name,
  pg_catalog.to_char(date_of_birth, 'YYYY-MM-DD') as date_of_birth, mobile, email,
  created_at as registered_at`;

// True for YYYY-MM-DD that is a real calendar date (the database would refuse 2003-13-45, and that
// error would abort the transaction of the caller).
function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// The fixed statement of findAccountContacts for the key (a test reads its plan with EXPLAIN), or
// undefined when the key cannot match an account (a bad UUID, a bad date or an empty list of IDs):
// no query then. Each value is a parameter; the compare is an equal compare (no LIKE).
export function accountContactsStatement(
  key: AccountContactKey,
): RawBuilder<AccountContactRow> | undefined {
  const order = sql`order by registration_no collate "C"`;
  switch (key.by) {
    case 'id':
      return UUID_PATTERN.test(key.id)
        ? sql<AccountContactRow>`select ${CONTACT_COLUMNS} from public.candidate_account
            where id = ${key.id}::uuid ${order}`
        : undefined;
    case 'ids': {
      const valid = key.ids.filter((id) => UUID_PATTERN.test(id));
      return valid.length === 0
        ? undefined
        : sql<AccountContactRow>`select ${CONTACT_COLUMNS} from public.candidate_account
            where id = any(${valid}::uuid[]) ${order}`;
    }
    case 'registrationNo':
      return sql<AccountContactRow>`select ${CONTACT_COLUMNS} from public.candidate_account
        where registration_no = ${key.registrationNo} ${order}`;
    case 'mobile':
      return sql<AccountContactRow>`select ${CONTACT_COLUMNS} from public.candidate_account
        where mobile = ${key.mobile} ${order}`;
    case 'email':
      return sql<AccountContactRow>`select ${CONTACT_COLUMNS} from public.candidate_account
        where email = ${key.email} ${order}`;
    case 'dateOfBirth':
      return isRealDate(key.dateOfBirth)
        ? sql<AccountContactRow>`select ${CONTACT_COLUMNS} from public.candidate_account
            where date_of_birth = ${key.dateOfBirth}::date
            ${key.after === undefined ? sql`` : sql`and registration_no collate "C" > ${key.after}`}
            ${order} limit ${ACCOUNT_CONTACT_DATE_LIMIT}`
        : undefined;
  }
}

// The accounts of the key, in the order of registration_no collate "C". A date of birth gives at
// most ACCOUNT_CONTACT_DATE_LIMIT accounts (1 page), with `after` only the accounts with a
// registration number after it ("C" order; keyset paging). The key 'ids' reads many accounts with 1 statement
// (an ID that is not a UUID is ignored). A date that is not a real date: [] with no query.
export async function findAccountContacts(
  db: Db,
  key: AccountContactKey,
): Promise<AccountContact[]> {
  const statement = accountContactsStatement(key);
  if (statement === undefined) return [];
  const result = await statement.execute(db);
  return result.rows.map((row) => ({ ...toIdentity(row), mobile: row.mobile, email: row.email }));
}

// Call it inside withAudit. id is the given UUID (the caller makes it before withAudit, for the
// objectId of the audit context), or a new random UUID. The registration number comes from
// nextval('public.candidate_registration_no_seq') and registrationNumber(now, value).
// created_at, updated_at and password_changed_at are now. Throws AccountConflictError.
export async function insertAccount(
  trx: Transaction<unknown>,
  input: {
    id?: string;
    name: string;
    dateOfBirth: string;
    mobile: string;
    email: string;
    passwordHash: string;
    now: Date;
  },
): Promise<CandidateAccount> {
  const next = await sql<{
    value: string;
  }>`select pg_catalog.nextval('public.candidate_registration_no_seq')::text as value`.execute(trx);
  const registrationNo = registrationNumber(input.now, Number(next.rows[0]?.value));
  const result = await write(() =>
    sql<AccountRow>`insert into public.candidate_account (id, registration_no, name,
      date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at)
    values (${input.id ?? randomUUID()}::uuid, ${registrationNo}, ${input.name}, ${input.dateOfBirth}::date,
      ${input.mobile}, ${input.email}, ${input.passwordHash}, ${input.now}, ${input.now},
      ${input.now})
    returning ${COLUMNS}`.execute(trx),
  );
  const row = result.rows[0];
  if (row === undefined) throw new Error('account_insert_failed');
  return toAccount(row);
}

// Call it inside withAudit. Changes the row only when each given expected value is the stored
// value, and only when the account has no staff lock (R1-116). Returns true when 1 row changed.
// setChangedAt is false only for a rehash. updated_at always changes. password_changed_at is always
// after the last lock or unlock, also when the clock of this server is late: else the new password
// would be an ended password (passwordEnded). expected.accessEndedAt is the end of the access that the
// caller read with the account: a lock or an unlock after that read refuses the change.
export async function updatePasswordHash(
  trx: Transaction<unknown>,
  input: {
    id: string;
    passwordHash: string;
    now: Date;
    expected: { mobile?: string; passwordHash?: string; accessEndedAt?: Date | null };
    setChangedAt: boolean;
  },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  const conditions = [sql`id = ${input.id}::uuid`, sql`staff_locked_at is null`];
  if (input.expected.mobile !== undefined) {
    conditions.push(sql`mobile = ${input.expected.mobile}`);
  }
  if (input.expected.passwordHash !== undefined) {
    conditions.push(sql`password_hash = ${input.expected.passwordHash}`);
  }
  if (input.expected.accessEndedAt !== undefined) {
    // A Date has only milliseconds.
    conditions.push(
      sql`date_trunc('milliseconds', staff_access_ended_at) is not distinct from ${input.expected.accessEndedAt}::timestamptz`,
    );
  }
  const changedAt = input.setChangedAt
    ? sql`, password_changed_at = greatest(${input.now}::timestamptz,
        staff_access_ended_at + interval '1 millisecond')`
    : sql``;
  const result = await write(() =>
    sql<{ id: string }>`update public.candidate_account
    set password_hash = ${input.passwordHash}, updated_at = ${input.now}${changedAt}
    where ${sql.join(conditions, sql` and `)}
    returning id::text as id`.execute(trx),
  );
  return result.rows.length === 1;
}

// Call it inside withAudit. Changes mobile or email from oldValue to newValue. An account with a staff
// lock (R1-116) does not change, except with alsoLocked: only the completion of a contact change
// request of the staff sets it. Returns true when 1 row changed. Throws AccountConflictError.
export async function updateContact(
  trx: Transaction<unknown>,
  input: {
    id: string;
    channel: Channel;
    oldValue: string;
    newValue: string;
    now: Date;
    alsoLocked?: true;
  },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  const alsoLocked = input.alsoLocked === true;
  const statement =
    input.channel === 'sms'
      ? sql<{ id: string }>`update public.candidate_account
        set mobile = ${input.newValue}, updated_at = ${input.now}
        where id = ${input.id}::uuid and mobile = ${input.oldValue}
          and (staff_locked_at is null or ${alsoLocked}::boolean)
        returning id::text as id`
      : sql<{ id: string }>`update public.candidate_account
        set email = ${input.newValue}, updated_at = ${input.now}
        where id = ${input.id}::uuid and email = ${input.oldValue}
          and (staff_locked_at is null or ${alsoLocked}::boolean)
        returning id::text as id`;
  const result = await write(() => statement.execute(trx));
  return result.rows.length === 1;
}

// The name and the date of birth of an account. A candidate can change them until the first
// submitted application (R1-152).
export interface Identity {
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
}

// Call it inside withAudit, after the check of the submitted applications (they are in the drive
// databases). next: values of normalizeName and checkDateOfBirth. Returns true when 1 row changed;
// false: other old values, a staff lock (R1-116) or no account.
export async function updateIdentity(
  trx: Transaction<unknown>,
  input: { id: string; old: Identity; next: Identity; now: Date },
): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id)) return false;
  const { old, next } = input;
  const result = await write(() =>
    sql<{ id: string }>`update public.candidate_account
      set name = ${next.name}, date_of_birth = ${next.dateOfBirth}::date, updated_at = ${input.now}
      where id = ${input.id}::uuid and name = ${old.name}
        and date_of_birth = ${old.dateOfBirth}::date and staff_locked_at is null
      returning id::text as id`.execute(trx),
  );
  return result.rows.length === 1;
}
