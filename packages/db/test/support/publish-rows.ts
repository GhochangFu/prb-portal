// Helpers of the tests of the central tables of the configuration publish (R1-29 migration 0012,
// R1-56 migration 0023): a transaction with the audit context, the failure of a refused statement,
// the chain check of R1-03 in SQL, and the rows of a staff account and of a version.
import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { withAdmin, withLogin } from './clients.js';
import { rejection } from './errors.js';
import { APP_PASSWORD, type World } from './world.js';

export const CENTRAL = 'prb_central';
export const APP = { user: 'prb_app', password: APP_PASSWORD };

export type Run = (client: pg.Client) => Promise<unknown>;

export interface Failure {
  code: unknown;
  message: unknown;
  constraint: unknown;
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// The SQLSTATE, the message and the constraint of a rejected query.
export async function failure(promise: Promise<unknown>): Promise<Failure> {
  const error = await rejection(promise);
  const field = (name: string): unknown =>
    typeof error === 'object' && error !== null && name in error
      ? (error as Record<string, unknown>)[name]
      : undefined;
  return { code: field('code'), message: field('message'), constraint: field('constraint') };
}

// begin, the audit context of the test (prb.actor_id staff-test, prb.reason test), an optional
// role, the statements, then rollback (or commit when `commit` is true).
export async function inTx<T>(
  client: pg.Client,
  fn: (client: pg.Client) => Promise<T>,
  options: { role?: 'prb_read'; commit?: boolean } = {},
): Promise<T> {
  await client.query('begin');
  try {
    if (options.role === 'prb_read') await client.query('set local role prb_read');
    await client.query(
      "select set_config('prb.actor_role', 'super_admin', true), set_config('prb.actor_id', 'staff-test', true), set_config('prb.reason', 'test', true)",
    );
    const result = await fn(client);
    if (options.commit === true) await client.query('commit');
    else await client.query('rollback');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

// The failure of the statement in a transaction that is rolled back.
export function refusedIn(
  client: pg.Client,
  statement: Run,
  options: { role?: 'prb_read' } = {},
): Promise<Failure> {
  return inTx(client, (c) => failure(statement(c)), options);
}

export function insertStaff(
  client: pg.Client,
  id: string,
  email: string,
  name: string,
): Promise<unknown> {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return client.query(
    "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, $3, 'super_admin', 'active', $4, false, now(), now())",
    [id, email, name, `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`],
  );
}

// The chain check of R1-03 in SQL (as duplicate-check.test.ts): after audit_link, each row has a
// seq, the seq numbers are 1 to n with no gap, the prev_hash of each row is the hash of the row
// before (64 zeros for seq 1), and the hash of each row is audit_row_hash of the row. The result
// is the number of bad rows.
export async function chainProblems(world: World): Promise<Record<string, number>> {
  await withLogin(world, APP, CENTRAL, async (client) => {
    await client.query("select audit_link('audit_event'), audit_link('audit_change')");
  });
  return withAdmin(world, CENTRAL, async (client) => {
    await client.query("set timezone = 'UTC'");
    const result = await client.query<{ event: number; change: number }>(
      "select (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as event, (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as change",
    );
    const row = result.rows[0];
    return { audit_event: row?.event ?? -1, audit_change: row?.change ?? -1 };
  });
}
