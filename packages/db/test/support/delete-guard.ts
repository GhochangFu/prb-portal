// A test support file (not a test) of R1-42: the server, the state G1 of the test-case file and the
// helpers of the tests of the trigger audit_delete_guard. The importer calls useGuardWorld() once.
import type pg from 'pg';
import { afterAll, beforeAll, expect } from 'vitest';
import { driveDb, withAdmin } from './clients.js';
import { rejection } from './errors.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './world.js';

export const CENTRAL = 'prb_central';
export const DRIVE_A = driveDb('drive_a');
export const RS = 'Duplicate row, order PRB/2026/17';

export type LoginName = 'app' | 'mig' | 'su';

// A statement with a fixed SQL text (design §16: no SQL text from a variable).
export type Run = (c: pg.Client) => Promise<pg.QueryResult>;

export interface Ctx {
  id: string;
  role: string;
  reason: string;
}

export interface ChangeRow {
  id: string;
  table_name: string;
  operation: string;
  db_user: string;
  actor_id: string | null;
  actor_role: string | null;
  ip: string | null;
  device: string | null;
  request_id: string | null;
  reason: string | null;
  order_no: string | null;
  row_key: Record<string, unknown> | null;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

export const ACTOR_NULLS = {
  actor_id: null,
  actor_role: null,
  ip: null,
  device: null,
  request_id: null,
  reason: null,
  order_no: null,
};

export let world: World;
export let su = ''; // session_user of the superuser of the container
let registry: { host: string; port: number } = { host: '', port: 0 }; // of drive_a and drive_b

// The server of the test file, with the drives drive_a and drive_b (state G).
export function useGuardWorld(): void {
  beforeAll(async () => {
    world = await startWorld();
    await world.drives('drive_a', 'drive_b');
    su = await withAdmin(world, CENTRAL, async (c) => {
      const r = await c.query<{ u: string }>('select session_user as u');
      return r.rows[0]?.u ?? '';
    });
    registry = await withAdmin(world, CENTRAL, async (c) => {
      const r = await c.query<{ host: string; port: number }>(
        "select host, port from drive_database where drive_code = 'drive_a'",
      );
      return r.rows[0] ?? { host: '', port: 0 };
    });
  });

  afterAll(async () => {
    await world.stop();
  });
}

export function login(name: LoginName, database: string): Promise<pg.Client> {
  if (name === 'su') return world.admin(database);
  return name === 'app'
    ? world.as('prb_app', APP_PASSWORD, database)
    : world.as('prb_migrator', MIGRATOR_PASSWORD, database);
}

export async function withClient<T>(
  name: LoginName,
  database: string,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = await login(name, database);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// The 3 settings of the runbook, for the open transaction.
export async function setCtx(client: pg.Client, ctx: Ctx): Promise<void> {
  await client.query(
    "select set_config('prb.actor_id', $1, true), set_config('prb.actor_role', $2, true), set_config('prb.reason', $3, true)",
    [ctx.id, ctx.role, ctx.reason],
  );
}

// begin, the context (when given), the statement, commit. An error rolls back and is thrown.
export async function inTx(
  client: pg.Client,
  ctx: Ctx | undefined,
  run: Run,
): Promise<pg.QueryResult> {
  await client.query('begin');
  try {
    if (ctx !== undefined) await setCtx(client, ctx);
    const result = await run(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  }
}

// E: the refusal of the rule. No value in the error.
export async function expectRefused(promise: Promise<unknown>): Promise<pg.DatabaseError> {
  const error = (await rejection(promise)) as pg.DatabaseError;
  expect(error.code).toBe('42501');
  expect(error.message).toBe('audit_delete_context_missing');
  expect(error.detail).toBeUndefined();
  expect(error.hint).toBeUndefined();
  return error;
}

// P(t): the privilege refusal comes before the guard.
export async function expectNoRight(promise: Promise<unknown>, table: string): Promise<void> {
  const error = (await rejection(promise)) as pg.DatabaseError;
  expect(error.code).toBe('42501');
  expect(error.message).toBe(`permission denied for table ${table}`);
}

export async function lastChangeId(database: string): Promise<string> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_change',
    );
    return r.rows[0]?.id ?? '0';
  });
}

export async function changesAfter(database: string, id: string): Promise<ChangeRow[]> {
  return withAdmin(world, database, async (c) => {
    const r = await c.query<ChangeRow>(
      'select id::text as id, table_name, operation, db_user, actor_id, actor_role, host(ip) as ip, device, request_id, reason, order_no, row_key, old_row, new_row from audit_change where audit_change.id > $1::bigint order by audit_change.id',
      [id],
    );
    return r.rows;
  });
}

// A count as the superuser: run gives 1 row with the column n.
export async function count(
  database: string,
  run: (c: pg.Client) => Promise<pg.QueryResult<{ n: number }>>,
): Promise<number> {
  return withAdmin(world, database, async (c) => (await run(c)).rows[0]?.n ?? -1);
}

// The count of rows of a table as the superuser. The name goes into SQL only through format('%I').
export async function rowCount(database: string, table: string): Promise<number> {
  return count(database, (c) =>
    c.query<{ n: number }>(
      "select (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', $1::text), false, true, '')))[1]::text::int as n",
      [table],
    ),
  );
}

export async function statisticId(gender: string, drive = 'drive_a'): Promise<string> {
  return withAdmin(world, CENTRAL, async (c) => {
    const r = await c.query<{ id: string }>(
      'select id::text as id from drive_statistic where drive_code = $1 and gender = $2',
      [drive, gender],
    );
    return r.rows[0]?.id ?? '';
  });
}

export const CTX_T: Ctx = { id: 'test-actor', role: 'system', reason: 'test setup' };

// State G1 of the test-case file, written as the superuser with ctxT.
export async function seed(): Promise<void> {
  await withAdmin(world, CENTRAL, async (c) => {
    await c.query('begin');
    await setCtx(c, CTX_T);
    await c.query('delete from candidate_summary');
    await c.query('delete from drive_statistic');
    await c.query('delete from drive_statistic_run');
    await c.query("delete from drive_database where drive_code not in ('drive_a', 'drive_b')");
    for (const code of ['drive_a', 'drive_b']) {
      await c.query(
        "insert into drive_database (drive_code, host, port, database_name, state, schema_version) values ($1, $2, $3, 'prb_drive_' || $1, 'ready', '0005_audit_delete_guard') on conflict (drive_code) do nothing",
        [code, registry.host, registry.port],
      );
    }
    await c.query(
      "insert into drive_database (drive_code, host, port, database_name, state) values ('drive_z', 'localhost', 5432, 'prb_drive_drive_z', 'failed')",
    );
    await c.query(
      "insert into drive_statistic (drive_code, stage, gender, application_count) values ('drive_a', 'applied', 'M', 3), ('drive_a', 'applied', 'F', 2)",
    );
    await c.query(
      "insert into drive_statistic_run (drive_code, calculated_at, application_count, group_count) values ('drive_a', now(), 5, 2)",
    );
    await c.query('delete from notification_log');
    await c.query(
      "insert into notification_log (job_id, purpose, channel, template_code, recipient_masked, status, provider, attempts, queued_at, finished_at) values (gen_random_uuid(), 'otp', 'email', 'otp_email', 'r***@example.org', 'sent', 'fake', 1, now(), now())",
    );
    await c.query('delete from audit_copy');
    await c.query(
      "insert into audit_copy (table_name, day, row_count, object_key, object_sha256) values ('audit_change', '2026-12-06', 0, 'k', repeat('a', 64))",
    );
    await c.query('delete from audit_chain_check');
    await c.query(
      "insert into audit_chain_check (database_name, table_name, status) values ('prb_central', 'audit_change', 'ok')",
    );
    await c.query('commit');
  });
  await withAdmin(world, DRIVE_A, async (c) => {
    await c.query('begin');
    await setCtx(c, CTX_T);
    await c.query('delete from application');
    await c.query(
      "insert into application (application_no, name) values ('A-0001', 'Rahim Sk'), ('A-0002', 'রহিম শেখ')",
    );
    await c.query('delete from audit_copy');
    await c.query(
      "insert into audit_copy (table_name, day, row_count, object_key, object_sha256) values ('audit_change', '2026-12-06', 0, 'k', repeat('a', 64))",
    );
    await c.query('commit');
  });
}

// Each privileged login, DELETE of A-0001 and TRUNCATE of summary_outbox on drive_a.
export const PRIVILEGED: LoginName[] = ['mig', 'su'];
export const DELETE_A1: Run = (c) =>
  c.query("delete from application where application_no = 'A-0001'");
export const TRUNCATE_OUTBOX: Run = (c) => c.query('truncate summary_outbox');

// The last ID of audit_change and audit_event of the central database and of drive_a. A refused
// statement (result E of the test cases) leaves both the same.
export async function auditMarks(): Promise<string[]> {
  const marks: string[] = [];
  for (const database of [CENTRAL, DRIVE_A]) {
    const r = await withClient('su', database, (c) =>
      c.query<{ change: string; event: string }>(
        'select (select coalesce(max(id), 0) from audit_change)::text as change, (select coalesce(max(id), 0) from audit_event)::text as event',
      ),
    );
    marks.push(`${database} ${r.rows[0]?.change ?? ''} ${r.rows[0]?.event ?? ''}`);
  }
  return marks;
}
