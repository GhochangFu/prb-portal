// The shared test support of the candidate worlds of the console e2e tests (duplicate-world.ts of
// R1-26, helpdesk-world.ts of R1-25): the settings of the running services, the superuser with no
// trigger, prb_app, the context and the password hash of the seeded candidates, and the removal of
// the candidates with the drive states of the start of a test. Test support (no test).
import { randomUUID } from 'node:crypto';
import { hashPassword } from '@prb/accounts';
import { openDatabase, parseConnectionUrl, type AuditContext } from '@prb/audit';
import type { Kysely } from 'kysely';
import pg from 'pg';
import { readState } from './state';

// The context of the seed writes of the candidates.
export const SEED_CONTEXT: AuditContext = {
  actorId: null,
  actorRole: 'system',
  action: 'test.seed',
  objectType: 'candidate_account',
  ip: null,
};

// The smallest Argon2id settings that hashPassword accepts: the seeded candidates never log in.
const CHEAP_ARGON2 = { memoryKib: 8, timeCost: 1, parallelism: 1 };
let passwordHash: Promise<string> | undefined;
/** 1 password hash for all the seeded candidates. */
export function seedHash(): Promise<string> {
  passwordHash ??= hashPassword(randomUUID(), CHEAP_ARGON2);
  return passwordHash;
}

/** A setting of the running e2e services (the state file). */
export function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

/** The superuser on prb_central with no trigger (a test set-up, not a change of the portal). */
export async function guardOff<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: setting('PRB_E2E_ADMIN_URL') });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('set session_replication_role = replica');
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** prb_app on prb_central for the time of fn. */
export async function asApp<T>(fn: (db: Kysely<unknown>) => Promise<T>): Promise<T> {
  const db = openDatabase<unknown>(parseConnectionUrl(setting('PRB_E2E_APP_URL')), 1);
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

/**
 * Removes each candidate (with the links, the duplicate entries and work, the summary and profile
 * rows) and sets the drive states of the start of a test: kpc26 failed, kpsi26 and wbpc26 ready.
 * The client is the one of guardOff().
 */
export async function clearCandidates(c: pg.Client): Promise<void> {
  // R1-68: the work rows of the hold re-check refer to the accounts.
  await c.query('delete from public.hold_check_work');
  // R1-105: the contact change requests refer to the accounts.
  await c.query('delete from public.contact_request');
  await c.query('delete from public.candidate_link');
  await c.query('delete from public.duplicate_entry');
  await c.query('delete from public.duplicate_check_work');
  await c.query('delete from public.candidate_summary');
  await c.query('delete from public.candidate_profile');
  await c.query('delete from public.candidate_account');
  await c.query("update public.drive_database set state = 'failed' where drive_code = $1", [
    'kpc26',
  ]);
  await c.query(
    "update public.drive_database set state = 'ready' where drive_code = any($1::text[])",
    [['kpsi26', 'wbpc26']],
  );
}
