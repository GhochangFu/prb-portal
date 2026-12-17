// R1-68: the store of the work rows of the hold re-check in the central database. This is the only
// file with SQL for hold_check_work (the pattern of the work functions of @prb/duplicates). The
// trigger hold_check_enqueue of the link table writes the rows; the step marks them.
import { sql, type Kysely, type Transaction } from 'kysely';

export interface HoldWorkItem {
  id: string; // a bigint as text
  accountId: string;
}

// Lead review N2: a row whose check fails gets a next attempt after a backoff (5 s, then 10 s,
// 20 s, ..., at most 1 hour). The attempt HOLD_WORK_MAX_ATTEMPTS that fails sets the row aside
// (failed_at); it is not taken again and stays in the table for an operator.
export const HOLD_WORK_MAX_ATTEMPTS = 10;
export const HOLD_WORK_FIRST_WAIT_MS = 5_000;
export const HOLD_WORK_MAX_WAIT_MS = 3_600_000;

// The wait after the failed attempt number `attempts` (1, 2, ...).
export function holdWorkWaitMs(attempts: number): number {
  return Math.min(HOLD_WORK_FIRST_WAIT_MS * 2 ** (attempts - 1), HOLD_WORK_MAX_WAIT_MS);
}

// The work rows that are not processed and not set aside, whose next attempt time is not after
// `now`, in the order of id, without the rows of `skip` (the rows that failed or that another run
// had in this job run).
export async function pendingHoldWork(
  db: Kysely<unknown> | Transaction<unknown>,
  limit: number,
  skip: readonly string[] = [],
  now: Date = new Date(),
): Promise<HoldWorkItem[]> {
  const result = await sql<{ id: string; account_id: string }>`select w.id::text as id,
      w.account_id::text as account_id
    from public.hold_check_work w
    where w.processed_at is null and w.failed_at is null
      and (w.next_attempt_at is null or w.next_attempt_at <= ${now})
      and w.id <> all(${skip}::bigint[])
    order by w.id
    limit ${limit}`.execute(db);
  return result.rows.map((row) => ({ id: row.id, accountId: row.account_id }));
}

// true when this transaction locked the row and the row is not processed (for update skip
// locked).
export async function claimHoldWork(trx: Transaction<unknown>, id: string): Promise<boolean> {
  const result = await sql<{ id: string }>`select id::text as id
    from public.hold_check_work
    where id = ${id}::bigint and processed_at is null and failed_at is null
    for update skip locked`.execute(trx);
  return result.rows.length === 1;
}

export async function markHoldWorkProcessed(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<void> {
  await sql`update public.hold_check_work set processed_at = ${now}
    where id = ${id}::bigint`.execute(trx);
}

// 1 failed attempt of a row that is not processed: attempts + 1, and the next attempt time, or
// failed_at at the last attempt. null when the row is processed or set aside.
export async function recordHoldWorkFailure(
  trx: Transaction<unknown>,
  id: string,
  now: Date,
): Promise<{ attempts: number; setAside: boolean } | null> {
  const row = await sql<{ attempts: number }>`select attempts from public.hold_check_work
    where id = ${id}::bigint and processed_at is null and failed_at is null
    for update`.execute(trx);
  const current = row.rows[0];
  if (current === undefined) return null;
  const attempts = current.attempts + 1;
  const setAside = attempts >= HOLD_WORK_MAX_ATTEMPTS;
  const next = setAside ? null : new Date(now.getTime() + holdWorkWaitMs(attempts));
  await sql`update public.hold_check_work
    set attempts = ${attempts}, next_attempt_at = ${next}, failed_at = ${setAside ? now : null}
    where id = ${id}::bigint`.execute(trx);
  return { attempts, setAside };
}
