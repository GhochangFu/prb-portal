// The actor context of a test write as prb_app. The audit trigger refuses a change by prb_app
// without it (audit_context_missing). @prb/db cannot use withAudit (plan change P2): these helpers
// make the same set_config calls, for the transaction only. R1-42: the test actor also has a
// reason, so that a privileged login (prb_migrator, the superuser) can delete or truncate with it
// (trigger audit_delete_guard).
import { sql, type Kysely, type QueryExecutorProvider, type Transaction } from 'kysely';
import type pg from 'pg';

// Sets the test actor in the open transaction of the client.
export async function setTestActor(client: pg.Client): Promise<void> {
  await client.query(
    "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
  );
}

// Sets the test actor in an open Kysely transaction (also a controlled transaction).
export async function setTestActorIn(trx: QueryExecutorProvider): Promise<void> {
  await sql`select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)`.execute(
    trx,
  );
}

// begin, the test actor, fn, commit. An error of fn rolls back and is thrown as it is.
export async function withTestActor<T>(client: pg.Client, fn: () => Promise<T>): Promise<T> {
  await client.query('begin');
  try {
    await setTestActor(client);
    const result = await fn();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

// The same in db.transaction().
export async function inTestActor<DB, T>(
  db: Kysely<DB>,
  fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await setTestActorIn(trx);
    return fn(trx);
  });
}

// The actor of the candidate cand-0001 (ctxC of @prb/test-world), in an open Kysely transaction.
async function setCandidateActorIn(trx: QueryExecutorProvider): Promise<void> {
  await sql`select set_config('prb.actor_id', 'cand-0001', true), set_config('prb.actor_role', 'candidate', true), set_config('prb.ip', '203.0.113.7', true), set_config('prb.request_id', 'req-0001', true)`.execute(
    trx,
  );
}

// The same as inTestActor, with the actor of ctxC, for the transaction only.
export async function inCandidateActor<DB, T>(
  db: Kysely<DB>,
  fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await setCandidateActorIn(trx);
    return fn(trx);
  });
}
