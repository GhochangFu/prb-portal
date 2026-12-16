// R1-68: the store of the work rows of the hold re-check in the central database. This is the only
// file with SQL for hold_check_work (the pattern of the work functions of @prb/duplicates). The
// trigger hold_check_enqueue of the link table writes the rows; the step marks them.
import { sql, type Kysely, type Transaction } from 'kysely';

export interface HoldWorkItem {
  id: string; // a bigint as text
  accountId: string;
}

// The work rows that are not processed, in the order of id, without the rows of `skip` (the rows
// that failed or that another run had in this job run).
export async function pendingHoldWork(
  db: Kysely<unknown> | Transaction<unknown>,
  limit: number,
  skip: readonly string[] = [],
): Promise<HoldWorkItem[]> {
  const result = await sql<{ id: string; account_id: string }>`select w.id::text as id,
      w.account_id::text as account_id
    from public.hold_check_work w
    where w.processed_at is null and w.id <> all(${skip}::bigint[])
    order by w.id
    limit ${limit}`.execute(db);
  return result.rows.map((row) => ({ id: row.id, accountId: row.account_id }));
}

// true when this transaction locked the row and the row is not processed (for update skip
// locked).
export async function claimHoldWork(trx: Transaction<unknown>, id: string): Promise<boolean> {
  const result = await sql<{ id: string }>`select id::text as id
    from public.hold_check_work
    where id = ${id}::bigint and processed_at is null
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
