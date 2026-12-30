// The lock of an account in a drive database (R1-152): pg_advisory_xact_lock(7273, hashtext(account
// ID)). The submit takes it before it reads the account and the profile from the central database.
// A change of the name or the date of birth takes it in each ready drive before it looks for a
// submitted application. So the 2 transactions run one after the other. The keys 7262 to 7272 are
// in use for other locks.
import { sql } from 'kysely';
import type { DriveTrx } from './drive-connections.provider.js';

const ACCOUNT_LOCK = 7273;

/** Call it in a transaction with the isolation level read committed. */
export async function lockAccountInDrive(trx: DriveTrx, accountId: string): Promise<void> {
  await sql`select pg_catalog.pg_advisory_xact_lock(${sql.lit(ACCOUNT_LOCK)},
    pg_catalog.hashtext(${accountId}))`.execute(trx);
}

/**
 * True when the account has a submitted application in the drive, in each state (also held or
 * cancelled). Call it after lockAccountInDrive, in the same transaction.
 */
export async function hasSubmittedApplication(trx: DriveTrx, accountId: string): Promise<boolean> {
  const result = await sql<{ found: boolean }>`select exists (
      select 1 from public.application
      where candidate_id = ${accountId} and submitted_at is not null
    ) as found`.execute(trx);
  return result.rows[0]?.found === true;
}
