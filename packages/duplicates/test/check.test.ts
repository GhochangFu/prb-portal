// The check step of the duplicate check (R1-08): 1 work item in 1 withAudit transaction, the
// batches of runDuplicateCheck and the job runDuplicateCheckJob, as prb_app.
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  checkWorkItem,
  pendingWork,
  runDuplicateCheck,
  runDuplicateCheckJob,
  type DuplicateCheckDeps,
  type WorkItem,
} from '../src/index.js';
import {
  CENTRAL,
  adminRows,
  changesAfter,
  fakeHash,
  maxChangeId,
  resetDuplicatesWorld,
  seedCandidate,
  startDuplicatesWorld,
  T0,
  type DuplicatesWorld,
} from './support/world.js';

interface Line {
  level: 'info' | 'error';
  fields: Record<string, unknown>;
}

// A logger that keeps its lines.
function recorder(): { lines: Line[]; info(f: object): void; error(f: object): void } {
  const lines: Line[] = [];
  return {
    lines,
    info: (fields) => lines.push({ level: 'info', fields: { ...(fields as Line['fields']) } }),
    error: (fields) => lines.push({ level: 'error', fields: { ...(fields as Line['fields']) } }),
  };
}

const failedLines = (lines: Line[]): Line[] =>
  lines.filter((line) => line.fields.event === 'duplicate_check_failed');

let world: DuplicatesWorld;
let log: ReturnType<typeof recorder>;

beforeAll(async () => {
  world = await startDuplicatesWorld();
});

beforeEach(async () => {
  await resetDuplicatesWorld(world);
  log = recorder();
});

afterAll(async () => {
  await world.pg.stop();
});

function deps(db: Kysely<unknown> = world.db): DuplicateCheckDeps {
  return { db, logger: log, now: () => T0 };
}

// runDuplicateCheck until no work item is pending (at most 20 runs).
async function settle(db: Kysely<unknown> = world.db): Promise<void> {
  for (let run = 0; run < 20; run += 1) {
    if ((await pendingWork(world.db, 1)).length === 0) return;
    await runDuplicateCheck(deps(db));
  }
  throw new Error('work items stay pending after 20 runs');
}

async function workOf(accountId: string): Promise<WorkItem> {
  const work = (await pendingWork(world.db, 100)).filter((item) => item.accountId === accountId);
  const item = work[0];
  if (item === undefined) throw new Error('no work item');
  return item;
}

async function entryPairs(): Promise<{ account_a: string; account_b: string; status: string }[]> {
  return adminRows(world, (admin) =>
    admin.query<{ account_a: string; account_b: string; status: string }>(
      'select account_a::text as account_a, account_b::text as account_b, status from duplicate_entry order by account_a, account_b',
    ),
  );
}

const pair = (x: string, y: string) =>
  x < y
    ? { account_a: x, account_b: y, status: 'open' }
    : { account_a: y, account_b: x, status: 'open' };

// As prb_migrator, in 1 transaction with the test actor.
async function asMigrator(fn: (client: pg.Client) => Promise<unknown>): Promise<void> {
  await withLogin(world.pg, MIGRATOR, CENTRAL, async (client) => {
    await client.query('begin');
    await client.query(
      "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
    );
    await fn(client);
    await client.query('commit');
  });
}

// A test trigger on duplicate_check_work: the UPDATE of the work item of an account whose name
// starts with FAILING fails each time, with a PostgreSQL error whose message and detail hold the
// name and the father's name (values that must not go to a log line).
async function setFailingWork(on: boolean): Promise<void> {
  await withAdmin(world.pg, CENTRAL, async (admin) => {
    if (!on) {
      await admin.query('drop trigger if exists test_fail_work on public.duplicate_check_work');
      await admin.query('drop function if exists public.test_fail_work()');
      return;
    }
    await admin.query(
      "create function public.test_fail_work() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$ declare v_name text; v_father text; begin select a.name, p.father_name into v_name, v_father from public.candidate_account a left join public.candidate_profile p on p.account_id = a.id where a.id = new.account_id; if v_name like 'FAILING%' then raise exception 'test failure for %', v_name using detail = 'father ' || coalesce(v_father, ''), errcode = 'P0001'; end if; return new; end $$",
    );
    await admin.query(
      'create trigger test_fail_work before update on public.duplicate_check_work for each row execute function public.test_fail_work()',
    );
  });
}

// n accounts named FAILING PERSON (dates of birth from 1980-01-01), each with a profile with a
// father and a mother: the trigger writes n work items, older than the items of later seeds.
async function seedFailing(n: number): Promise<void> {
  await withAdmin(world.pg, CENTRAL, async (admin) => {
    await admin.query('begin');
    await admin.query(
      "select set_config('prb.actor_id', 'test-actor', true), set_config('prb.actor_role', 'system', true), set_config('prb.reason', 'test setup', true)",
    );
    await admin.query(
      "with n as (select g as n from pg_catalog.generate_series(1, $1::int) g), a as (insert into candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) select gen_random_uuid(), 'WBPRB26R' || lpad((200000 + n.n)::text, 7, '0'), 'FAILING PERSON', date '1980-01-01' + n.n, (7100000000 + n.n)::text, 'f' || n.n || '@example.test', $2, now(), now(), now() from n returning id) insert into candidate_profile (account_id, version, father_name, mother_name) select a.id, 1, 'FAILING FATHER', 'FAILING MOTHER' from a",
      [n, fakeHash()],
    );
    await admin.query('commit');
  });
}

async function setInsertRight(grant: boolean): Promise<void> {
  await withAdmin(world.pg, CENTRAL, (admin) =>
    grant
      ? admin.query('grant insert on public.duplicate_entry to prb_app')
      : admin.query('revoke insert on public.duplicate_entry from prb_app'),
  );
}

describe('the check step', () => {
  it('TC-R1-08-27 a work item that is processed 2 times makes 1 entry', async () => {
    await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const before = await maxChangeId(world);
    const work = await workOf(u2);

    expect(await checkWorkItem(deps(), work)).toStrictEqual({ result: 'processed', entries: 1 });
    await asMigrator((client) =>
      client.query(
        'update public.duplicate_check_work set processed_at = null where id = $1::bigint',
        [work.id],
      ),
    );
    expect(await checkWorkItem(deps(), work)).toStrictEqual({ result: 'processed', entries: 0 });

    expect(failedLines(log.lines)).toHaveLength(0);
    expect(await entryPairs()).toHaveLength(1);
    const inserts = (await changesAfter(world, before)).filter(
      (row) => row.table_name === 'duplicate_entry' && row.operation === 'INSERT',
    );
    expect(inserts).toHaveLength(1);
  });

  it('TC-R1-08-30 each matching pair goes to the queue', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    const u5 = await seedCandidate(world, 'C5');
    const u10 = await seedCandidate(world, 'C10');

    await settle();

    const rows = await entryPairs();
    expect(rows).toStrictEqual(
      [pair(u1, u2), pair(u1, u10), pair(u2, u10)].sort((x, y) =>
        `${x.account_a}${x.account_b}` < `${y.account_a}${y.account_b}` ? -1 : 1,
      ),
    );
    expect(JSON.stringify(rows)).not.toContain(u5);
  });

  it('TC-R1-08-33 another date of birth and another father make no entry', async () => {
    await seedCandidate(world, 'C6');
    await seedCandidate(world, 'C7');
    await settle();
    const u1 = await seedCandidate(world, 'C1');

    await settle();

    expect(await entryPairs()).toHaveLength(0);
    const events = await adminRows(world, (admin) =>
      admin.query<{ new_value: unknown; txid: string }>(
        "select new_value, txid::text as txid from audit_event where action = 'duplicate.check' and object_id = $1",
        [u1],
      ),
    );
    expect(events.map((row) => row.new_value)).toStrictEqual([{ entries: 0 }]);
    const changes = await adminRows(world, (admin) =>
      admin.query<{ table_name: string; operation: string }>(
        'select table_name, operation from audit_change where txid::text = $1 order by id',
        [events[0]?.txid],
      ),
    );
    expect(changes).toStrictEqual([{ table_name: 'duplicate_check_work', operation: 'UPDATE' }]);
  });

  it('TC-R1-08-35 names with SQL text are only data', async () => {
    const values = {
      name: "ROBERT'); DROP TABLE duplicate_entry;--",
      father: "D'SOUZA-ROY",
      dateOfBirth: '2001-01-01',
    };
    const x1 = await seedCandidate(world, 'C1', { values });
    const x2 = await seedCandidate(world, 'C2', { values });
    await asMigrator((client) =>
      client.query('insert into public.duplicate_check_work (account_id) values ($1::uuid)', [x2]),
    );

    let failed = 0;
    for (let run = 0; run < 20 && (await pendingWork(world.db, 1)).length > 0; run += 1) {
      failed += (await runDuplicateCheck(deps())).failed;
    }

    expect(failed).toBe(0);
    const tables = await adminRows(world, (admin) =>
      admin.query<{ entry: string | null; account: string | null }>(
        "select to_regclass('public.duplicate_entry')::text as entry, to_regclass('public.candidate_account')::text as account",
      ),
    );
    expect(tables).toStrictEqual([{ entry: 'duplicate_entry', account: 'candidate_account' }]);
    expect(await entryPairs()).toStrictEqual([pair(x1, x2)]);
  });

  it('TC-R1-08-23 (step) a failed item stays unprocessed, and the run goes on with the next item', async () => {
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    // Only the work items of u2 (a match) and of u6 (no match) are pending.
    const first = await workOf(u1);
    await asMigrator((client) =>
      client.query(
        'update public.duplicate_check_work set processed_at = now() where id = $1::bigint',
        [first.id],
      ),
    );
    const u6 = await seedCandidate(world, 'C6');
    const work2 = await workOf(u2);
    await workOf(u6);

    await setInsertRight(false);
    try {
      const run = await runDuplicateCheck(deps());
      expect(run).toStrictEqual({ processed: 1, skipped: 0, failed: 1, entries: 0 });
    } finally {
      await setInsertRight(true);
    }

    const pending = await pendingWork(world.db, 10);
    expect(pending).toStrictEqual([work2]);
    const failed = failedLines(log.lines);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.level).toBe('error');
    expect(failed[0]?.fields).toMatchObject({
      accountId: u2,
      workId: work2.id,
      errorCode: '42501',
    });
  });

  it('TC-R1-08-29 (step) 2 runs at the same time make 1 entry', async () => {
    await seedCandidate(world, 'C1');
    await seedCandidate(world, 'C2');
    const before = await maxChangeId(world);
    const other = world.pg.appDb(CENTRAL, 4);

    for (let round = 0; round < 20 && (await pendingWork(world.db, 1)).length > 0; round += 1) {
      await Promise.all([runDuplicateCheck(deps()), runDuplicateCheck(deps(other))]);
    }

    expect(await pendingWork(world.db, 10)).toStrictEqual([]);
    expect(await entryPairs()).toHaveLength(1);
    const inserts = (await changesAfter(world, before)).filter(
      (row) => row.table_name === 'duplicate_entry' && row.operation === 'INSERT',
    );
    expect(inserts).toHaveLength(1);
    expect(failedLines(log.lines)).toHaveLength(0);
  });

  it('TC-R1-08-21 (job) runDuplicateCheckJob opens its pool, runs the batches and closes the pool', async () => {
    await seedCandidate(world, 'C1');
    await seedCandidate(world, 'C2');
    const connections = async (): Promise<number> => {
      const rows = await adminRows(world, (admin) =>
        admin.query<{ n: number }>(
          "select count(*)::int as n from pg_stat_activity where usename = 'prb_app'",
        ),
      );
      return rows[0]?.n ?? -1;
    };
    const before = await connections();

    const sums = await runDuplicateCheckJob({
      centralDatabaseUrl: world.pg.appUrl,
      logger: log,
      now: () => T0,
    });

    expect(sums).toStrictEqual({ processed: 2, skipped: 0, failed: 0, entries: 1 });
    expect(await entryPairs()).toHaveLength(1);
    // The server ends a backend shortly after the client closes it.
    let after = await connections();
    for (let wait = 0; wait < 40 && after !== before; wait += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      after = await connections();
    }
    expect(after).toBe(before);

    const closed = new URL(world.pg.appUrl);
    closed.port = '1';
    closed.hostname = '127.0.0.1';
    await expect(
      runDuplicateCheckJob({ centralDatabaseUrl: closed.toString(), logger: log }),
    ).rejects.toThrow();
  });

  it('TC-R1-08-76 a different mother name makes no entry', async () => {
    await seedCandidate(world, 'C1');
    await settle();
    const u2 = await seedCandidate(world, 'C2', { values: { mother: 'RINA GHOSH' } });

    await settle();

    expect(await entryPairs()).toHaveLength(0);
    const events = await adminRows(world, (admin) =>
      admin.query<{ new_value: unknown }>(
        "select new_value from audit_event where action = 'duplicate.check' and object_id = $1",
        [u2],
      ),
    );
    expect(events.map((row) => row.new_value)).toStrictEqual([{ entries: 0 }]);
  });

  it('TC-R1-08-77 an account with no mother name is not compared until it has one', async () => {
    const u1 = await seedCandidate(world, 'C1', { values: { mother: null } });
    const u2 = await seedCandidate(world, 'C2');

    await settle();
    expect(await entryPairs(), 'no mother').toHaveLength(0);

    await asMigrator((client) =>
      client.query(
        "update public.candidate_profile set mother_name = 'MITA MONDAL' where account_id = $1::uuid",
        [u1],
      ),
    );
    await settle();
    expect(await entryPairs(), 'with the mother').toStrictEqual([pair(u1, u2)]);
  });

  it('TC-R1-08-84 a work item that fails each time does not block the newer items', async () => {
    await seedFailing(101);
    const u1 = await seedCandidate(world, 'C1');
    const u2 = await seedCandidate(world, 'C2');
    // The pending items come in the order of their number (not of the text of the number).
    const ids = (await pendingWork(world.db, 200)).map((item) => Number(item.id));
    expect(ids).toHaveLength(103);
    expect(ids).toStrictEqual([...ids].sort((x, y) => x - y));
    await setFailingWork(true);
    try {
      const sums = await runDuplicateCheckJob({
        centralDatabaseUrl: world.pg.appUrl,
        logger: log,
        now: () => T0,
      });
      expect(sums).toStrictEqual({ processed: 2, skipped: 0, failed: 101, entries: 1 });
    } finally {
      await setFailingWork(false);
    }

    expect(await entryPairs()).toStrictEqual([pair(u1, u2)]);
    const pending = await pendingWork(world.db, 200);
    expect(pending).toHaveLength(101);
    expect(pending.map((item) => item.accountId)).not.toContain(u1);
    expect(pending.map((item) => item.accountId)).not.toContain(u2);
    expect(failedLines(log.lines)).toHaveLength(101);
  });

  it('TC-R1-08-85 the log line of a failed work item has no message, no detail and no value', async () => {
    const values = { name: 'FAILING ANANYA MANDAL', father: 'SUBRATA MANDAL' };
    const u2 = await seedCandidate(world, 'C2', { values });
    const work = await workOf(u2);
    await setFailingWork(true);
    try {
      expect(await checkWorkItem(deps(), work)).toStrictEqual({ result: 'failed', entries: 0 });
    } finally {
      await setFailingWork(false);
    }

    const failed = failedLines(log.lines);
    expect(failed).toHaveLength(1);
    const fields = failed[0]?.fields ?? {};
    expect(Object.keys(fields).sort()).toStrictEqual(
      ['accountId', 'errorCode', 'errorName', 'event', 'workId'].sort(),
    );
    expect(fields).toMatchObject({ accountId: u2, workId: work.id, errorCode: 'P0001' });
    const text = JSON.stringify(failed);
    for (const value of [values.name, values.father, 'ANANYA', 'test failure', 'father ']) {
      expect(text, value).not.toContain(value);
    }
  });
});
