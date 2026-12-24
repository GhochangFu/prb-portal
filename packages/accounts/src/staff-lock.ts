// The staff lock of an account (R1-116, central migration 0036): a super admin locks an account that
// another person took over. It is not the login delay of R1-46 (login-limit-keys.ts). The columns are
// in candidate_account, so the lock of the row makes a lock serial with each other write of the
// account. Only the login prb_admin can write them. The writes run in the transaction of withAudit of
// the caller. No function here writes the reason in an error.
import { sql, type Kysely, type Transaction } from 'kysely';
import type { CandidateAccount } from './store.js';

type Db = Kysely<unknown> | Transaction<unknown>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// What the candidate group needs to know. endedAt: the time of the last lock or unlock, or null.
// passwordEnded: the stored password is from before that time.
export interface AccountAccess {
  locked: boolean;
  endedAt: Date | null;
  passwordEnded: boolean;
}

export interface StaffLock {
  lockedAt: Date;
  lockedBy: string; // the ID of the staff account
  reason: string;
}

export interface AccountStaffLock {
  id: string;
  registrationNo: string;
  name: string;
  lock: StaffLock | null;
}

// True when a session of the account does not work: the account is locked, or the session started at
// or before the last lock or unlock, or the candidate has no new password after it. No right session
// can start before the new password, so a session from a server with a clock that is ahead does not
// work. createdAt is in milliseconds.
export function sessionEnded(access: AccountAccess, createdAt: number): boolean {
  return (
    access.locked ||
    access.passwordEnded ||
    (access.endedAt !== null && createdAt <= access.endedAt.getTime())
  );
}

// True when the stored password is from before the last lock or unlock. Such a password never works,
// also when it verifies: the candidate sets a new one with the password reset. Each check of a
// password outside a session must also use this rule.
export function passwordEnded(account: Pick<CandidateAccount, 'access'>): boolean {
  return account.access.passwordEnded;
}

interface AccessRow {
  locked: boolean;
  ended_at: Date | null;
  password_ended: boolean;
}

const toAccess = (row: AccessRow | undefined): AccountAccess | undefined =>
  row === undefined
    ? undefined
    : {
        locked: row.locked,
        endedAt: row.ended_at,
        passwordEnded: row.password_ended,
      };

// The access of the account now. undefined: no account.
export async function findAccountAccess(db: Db, id: string): Promise<AccountAccess | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<AccessRow>`select staff_locked_at is not null as locked,
      staff_access_ended_at as ended_at,
      coalesce(password_changed_at <= staff_access_ended_at, false) as password_ended
    from public.candidate_account where id = ${id}::uuid`.execute(db);
  return toAccess(result.rows[0]);
}

// The same, and no lock can start before the end of the transaction. The lock order is always the
// row of candidate_account first, then a row of contact_request (0031).
export async function holdAccountAccess(
  trx: Transaction<unknown>,
  id: string,
): Promise<AccountAccess | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<AccessRow>`select staff_locked_at is not null as locked,
      staff_access_ended_at as ended_at,
      coalesce(password_changed_at <= staff_access_ended_at, false) as password_ended
    from public.candidate_account where id = ${id}::uuid for share`.execute(trx);
  return toAccess(result.rows[0]);
}

interface LockRow {
  id: string;
  registration_no: string;
  name: string;
  locked_at: Date | null;
  locked_by: string | null;
  reason: string | null;
}

function toLock(row: LockRow): StaffLock | null {
  if (row.locked_at === null || row.locked_by === null || row.reason === null) return null;
  return { lockedAt: row.locked_at, lockedBy: row.locked_by, reason: row.reason };
}

// The lock of the account for the admin group. undefined: no account.
export async function findStaffLock(db: Db, id: string): Promise<AccountStaffLock | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<LockRow>`select id::text as id, registration_no, name,
      staff_locked_at as locked_at, staff_locked_by::text as locked_by, staff_lock_reason as reason
    from public.candidate_account where id = ${id}::uuid`.execute(db);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return { id: row.id, registrationNo: row.registration_no, name: row.name, lock: toLock(row) };
}

// The lock with the row lock of the account: of 2 writes at the same time, the second one sees the
// result of the first one. undefined: no account.
async function lockRow(
  trx: Transaction<unknown>,
  id: string,
): Promise<{ lock: StaffLock | null } | undefined> {
  if (!UUID_PATTERN.test(id)) return undefined;
  const result = await sql<LockRow>`select id::text as id, registration_no, name,
      staff_locked_at as locked_at, staff_locked_by::text as locked_by, staff_lock_reason as reason
    from public.candidate_account where id = ${id}::uuid for no key update`.execute(trx);
  const row = result.rows[0];
  return row === undefined ? undefined : { lock: toLock(row) };
}

export interface SetStaffLockResult {
  status: 'locked' | 'already_locked' | 'not_found';
}

// Call it inside withAudit. Locks the account and ends its access. The end is never before the last
// change of the password, and each lock and unlock moves it: the clock of another server can be ahead. The reason has 1 to 1000
// characters (the caller checks it).
export async function setStaffLock(
  trx: Transaction<unknown>,
  input: { id: string; staffId: string; reason: string; now: Date },
): Promise<SetStaffLockResult> {
  const found = await lockRow(trx, input.id);
  if (found === undefined) return { status: 'not_found' };
  if (found.lock !== null) return { status: 'already_locked' };
  await sql`update public.candidate_account
    set staff_locked_at = ${input.now}, staff_locked_by = ${input.staffId}::uuid,
      staff_lock_reason = ${input.reason},
      staff_access_ended_at =
        greatest(staff_access_ended_at + interval '1 millisecond', password_changed_at,
          ${input.now}::timestamptz)
    where id = ${input.id}::uuid`.execute(trx);
  return { status: 'locked' };
}

export type EndStaffLockResult =
  { status: 'unlocked'; before: StaffLock } | { status: 'not_locked' | 'not_found' };

// Call it inside withAudit. Unlocks the account. The sessions and the password from before the unlock
// stay ended.
export async function endStaffLock(
  trx: Transaction<unknown>,
  input: { id: string; now: Date },
): Promise<EndStaffLockResult> {
  const found = await lockRow(trx, input.id);
  if (found === undefined) return { status: 'not_found' };
  if (found.lock === null) return { status: 'not_locked' };
  await sql`update public.candidate_account
    set staff_locked_at = null, staff_locked_by = null, staff_lock_reason = null,
      staff_access_ended_at = greatest(staff_access_ended_at + interval '1 millisecond',
        ${input.now}::timestamptz)
    where id = ${input.id}::uuid`.execute(trx);
  return { status: 'unlocked', before: found.lock };
}
