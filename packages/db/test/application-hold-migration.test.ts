// R1-68 drive migration 0016_application_hold (the hold rows of the rule "the first complete
// application stays valid", design §7) and central migration 0025_hold_check_work (the work rows
// of the re-check after a link or an unlink, and the trigger hold_check_enqueue on
// candidate_link). @prb/db cannot use @prb/test-world: the world of this package gives the
// states. Test-case edits E1 and E2 of the item plan: the start states are "each file before the
// new file", and the hold rows are seeded with SQL.
import { randomBytes, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDriveDatabase, migrateCentral, runCli } from '../src/index.js';
import { a1, a2, insertWith } from './support/accounts.js';
import { withTestActor } from './support/actor.js';
import { driveDb, historyOf, withAdmin, withLogin } from './support/clients.js';
import { recordIo } from './support/cli-io.js';
import { rejection } from './support/errors.js';
import { testFolder } from './support/folders.js';
import { APP_PASSWORD, MIGRATOR_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const DRIVE_MIGRATION = '0016_application_hold';
const CENTRAL_MIGRATION = '0025_hold_check_work';
const APP = { user: 'prb_app', password: APP_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const T1 = '2024-03-10T06:30:00.000Z';
const T1_60 = '2024-03-10T06:31:00.000Z';
const DIRS = {
  central: fileURLToPath(new URL('../migrations/central/', import.meta.url)),
  drive: fileURLToPath(new URL('../migrations/drive/', import.meta.url)),
};

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

// The real files of a folder before the given file (names without .sql).
async function filesBefore(kind: 'central' | 'drive', migration: string): Promise<string[]> {
  return (await readdir(DIRS[kind]))
    .filter((file) => file.endsWith('.sql'))
    .map((file) => file.slice(0, -'.sql'.length))
    .filter((name) => name < migration)
    .sort();
}

// The SQLSTATE of a rejected statement.
async function code(promise: Promise<unknown>): Promise<unknown> {
  const error = await rejection(promise);
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

// 1 statement in its own transaction with the test actor.
function as(
  login: { user: string; password: string },
  database: string,
  run: (client: pg.Client) => Promise<pg.QueryResult>,
): Promise<pg.QueryResult> {
  return withLogin(world, login, database, (client) => withTestActor(client, () => run(client)));
}

// 1 submitted application row with each column of application_submitted_check, inserted as the
// superuser with the test actor. The fee agrees with application_fee_payment_check.
async function seedRow(
  no: string,
  candidate: string,
  state: string,
  paymentState: string,
  submittedAt: string,
): Promise<string> {
  const fee = paymentState === 'not_required' ? '0.00' : '170.00';
  const result = await withAdmin(world, DRIVE, (client) =>
    withTestActor(client, () =>
      client.query<{ id: string }>(
        'insert into application (application_no, name, candidate_id, state, fee, payment_state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at) values ($1, \'Test Name\', $2, $3, $4::numeric, $5, 1, \'t_nofee_2024.v1\', \'{"name":"x"}\'::jsonb, \'Kolkata\', \'{"set":"constable2024","items":["a"]}\'::jsonb, \'["name"]\'::jsonb, \'{"photo":{"textVersion":1},"signature":{"textVersion":1}}\'::jsonb, $6::timestamptz) returning id::text as id',
        [no, candidate, state, fee, paymentState, submittedAt],
      ),
    ),
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}

async function rowsOf(table: 'application' | 'application_hold'): Promise<unknown[]> {
  return withAdmin(world, DRIVE, async (client) => {
    const result =
      table === 'application'
        ? await client.query<{ row: unknown }>(
            'select to_jsonb(t) as row from application t order by t.id',
          )
        : await client.query<{ row: unknown }>(
            'select to_jsonb(t) as row from application_hold t order by t.id',
          );
    return result.rows.map((r) => r.row);
  });
}

// The rows of audit_change of 1 table of the drive database.
async function changesOf(table: string): Promise<{ operation: string; db_user: string }[]> {
  return withAdmin(world, DRIVE, async (client) => {
    const result = await client.query<{ operation: string; db_user: string }>(
      'select operation, db_user from audit_change where table_name = $1 order by id',
      [table],
    );
    return result.rows;
  });
}

// The chain check of R1-03 in SQL (as duplicate-check.test.ts), on the drive database.
async function chainProblems(): Promise<Record<string, number>> {
  await withLogin(world, APP, DRIVE, async (client) => {
    await client.query("select audit_link('audit_event'), audit_link('audit_change')");
  });
  return withAdmin(world, DRIVE, async (client) => {
    await client.query("set timezone = 'UTC'");
    const result = await client.query<{ event: number; change: number }>(
      "select (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as event, (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as change",
    );
    const row = result.rows[0];
    return { audit_event: row?.event ?? -1, audit_change: row?.change ?? -1 };
  });
}

// The state of TC-R1-68-13: 2 submitted rows (the second held) and 1 open hold of the second row
// that names the first, inserted as prb_migrator.
async function holdState(): Promise<{ first: string; second: string; hold: string }> {
  await world.drives('drive_a');
  const first = await seedRow('TN24000001', 'cand-68-1', 'submitted', 'not_required', T1);
  const second = await seedRow('TN24000002', 'cand-68-2', 'held', 'not_required', T1_60);
  const hold = randomUUID();
  await as(MIGRATOR, DRIVE, (c) =>
    c.query(
      "insert into application_hold (id, application_id, valid_application_id, trigger, held_at) values ($1, $2, $3, 'submit', $4)",
      [hold, second, first, T1_60],
    ),
  );
  return { first, second, hold };
}

describe('R1-68 the drive migration 0016_application_hold', () => {
  it('TC-R1-68-12 the drive migration adds application_hold, keeps the application rows, and a second run applies nothing', async () => {
    await world.stateC();
    const before = await testFolder('drive', {}, undefined, {
      only: await filesBefore('drive', DRIVE_MIGRATION),
    });
    await createDriveDatabase(
      { code: 'drive_a' },
      { url: world.migratorUrl, migrationsDir: before },
    );
    await seedRow('TN24000001', 'cand-68-1', 'submitted', 'not_required', T1);
    await seedRow('TN24000002', 'cand-68-2', 'submitted', 'not_required', T1_60);
    const rows = await rowsOf('application');

    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const first = recordIo();
    expect(await runCli(['migrate'], env, first)).toBe(0);
    // R1-22 and R1-117: the drive files 0018, 0032, 0043 (R1-153), 0045 (R1-170) and 0046
    // (R1-171) come after 0016.
    expect(first.lines).toContain('drive drive_a: applied 7');
    expect(first.lines).toContain(`  ${DRIVE_MIGRATION}`);
    expect(first.lines).toContain('  0018_application_edit');

    await withAdmin(world, DRIVE, async (client) => {
      expect((await historyOf(client)).map((r) => r.name)).toContain(DRIVE_MIGRATION);
      const columns = await client.query<{ column_name: string; type: string; nullable: boolean }>(
        "select column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = 'application_hold' order by ordinal_position",
      );
      expect(columns.rows.map((r) => [r.column_name, r.type, r.nullable])).toEqual([
        ['id', 'uuid', false],
        ['application_id', 'bigint', false],
        ['valid_application_id', 'bigint', false],
        ['trigger', 'text', false],
        ['held_at', 'timestamp with time zone', false],
        ['status', 'text', false],
        ['decided_at', 'timestamp with time zone', true],
        ['decided_by', 'uuid', true],
        ['decision_reason', 'text', true],
      ]);
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    // R1-22: drive file 0018 adds the edit count, 0 in each old row.
    expect(await rowsOf('application')).toEqual(
      rows.map((row) => ({ ...(row as object), edit_count: 0 })),
    );
    expect(rows.map((r) => (r as { state: string }).state)).toEqual(['submitted', 'submitted']);
    expect(await rowsOf('application_hold')).toEqual([]);

    const second = recordIo();
    expect(await runCli(['migrate'], env, second)).toBe(0);
    expect(second.lines).toContain('drive drive_a: applied 0');
  });

  it('TC-R1-68-13 prb_app can read and add a hold and update only the 5 decision columns', async () => {
    const { first } = await holdState();
    const holds = await rowsOf('application_hold');
    expect(holds).toHaveLength(1);

    await withLogin(world, APP, DRIVE, async (client) => {
      const table = await client.query<{ p: string; ok: boolean }>(
        "select p, has_table_privilege('prb_app', 'public.application_hold', p) as ok from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE']) as p",
      );
      expect(Object.fromEntries(table.rows.map((r) => [r.p, r.ok]))).toEqual({
        SELECT: true,
        INSERT: true,
        DELETE: false,
        TRUNCATE: false,
      });
      const columns = await client.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'application_hold' and has_column_privilege('prb_app', 'public.application_hold', column_name, 'UPDATE') order by ordinal_position",
      );
      expect(columns.rows.map((r) => r.column_name)).toEqual([
        'valid_application_id',
        'status',
        'decided_at',
        'decided_by',
        'decision_reason',
      ]);
      const read = await client.query<{ p: string; ok: boolean }>(
        "select p, has_table_privilege('prb_read', 'public.application_hold', p) as ok from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as p",
      );
      expect(Object.fromEntries(read.rows.map((r) => [r.p, r.ok]))).toEqual({
        SELECT: true,
        INSERT: false,
        UPDATE: false,
        DELETE: false,
        TRUNCATE: false,
      });
      const owner = await client.query<{ owner: string }>(
        "select tableowner as owner from pg_tables where schemaname = 'public' and tablename = 'application_hold'",
      );
      expect(owner.rows[0]?.owner).not.toBe('prb_app');
    });

    expect(await code(as(APP, DRIVE, (c) => c.query('delete from application_hold'))), '(a)').toBe(
      '42501',
    );
    expect(await code(as(APP, DRIVE, (c) => c.query('truncate application_hold'))), '(b)').toBe(
      '42501',
    );
    expect(
      await code(
        as(APP, DRIVE, (c) => c.query('update application_hold set application_id = $1', [first])),
      ),
      '(c)',
    ).toBe('42501');
    expect(
      await code(as(APP, DRIVE, (c) => c.query('update application_hold set held_at = now()'))),
      '(d)',
    ).toBe('42501');
    expect(
      await code(as(APP, DRIVE, (c) => c.query("update application_hold set trigger = 'link'"))),
      '(e)',
    ).toBe('42501');
    expect(await rowsOf('application_hold')).toEqual(holds);
  });

  it('TC-R1-68-14 the database refuses a bad hold row, and a change with SQL is in the audit log', async () => {
    const { first, second, hold } = await holdState();
    const update = (run: (client: pg.Client) => Promise<pg.QueryResult>) =>
      as(MIGRATOR, DRIVE, run);
    const staff = randomUUID();

    expect(
      await code(
        as(MIGRATOR, DRIVE, (c) =>
          c.query(
            "insert into application_hold (id, application_id, valid_application_id, trigger, held_at) values ($1, $2, $3, 'link', now())",
            [randomUUID(), second, first],
          ),
        ),
      ),
      '(a)',
    ).toBe('23505');
    expect(
      await code(
        update((c) =>
          c.query(
            "update application_hold set status = 'released', decided_at = now() where id = $1",
            [hold],
          ),
        ),
      ),
      '(b)',
    ).toBe('23514');
    expect(
      await code(
        update((c) =>
          c.query(
            "update application_hold set status = 'lifted', decided_at = now(), decided_by = $2 where id = $1",
            [hold, staff],
          ),
        ),
      ),
      '(c)',
    ).toBe('23514');
    expect(
      await code(
        update((c) => c.query("update application_hold set status = 'done' where id = $1", [hold])),
      ),
      '(d)',
    ).toBe('23514');
    expect(
      await code(
        update((c) =>
          c.query(
            "update application_hold set status = 'released', decided_at = now(), decided_by = $2, decision_reason = $3 where id = $1",
            [hold, staff, ''],
          ),
        ),
      ),
      '(e)',
    ).toBe('23514');
    expect(
      await code(
        update((c) =>
          c.query(
            "update application_hold set status = 'released', decided_at = now(), decided_by = $2, decision_reason = $3 where id = $1",
            [hold, staff, 'a'.repeat(1001)],
          ),
        ),
      ),
      '(f)',
    ).toBe('23514');
    expect(
      await code(
        update((c) =>
          c.query(
            'update application_hold set valid_application_id = application_id where id = $1',
            [hold],
          ),
        ),
      ),
      '(g)',
    ).toBe('23514');
    expect(
      await code(
        as(MIGRATOR, DRIVE, (c) =>
          c.query(
            "insert into application_hold (id, application_id, valid_application_id, trigger, held_at) values ($1, 999999, $2, 'link', now())",
            [randomUUID(), first],
          ),
        ),
      ),
      '(h)',
    ).toBe('23503');

    const updatesBefore = (await changesOf('application_hold')).filter(
      (c) => c.operation === 'UPDATE',
    );
    await update((c) =>
      c.query(
        "update application_hold set status = 'cancelled', decided_at = now(), decided_by = $2, decision_reason = 'sql' where id = $1",
        [hold, randomUUID()],
      ),
    );
    const updates = (await changesOf('application_hold')).filter((c) => c.operation === 'UPDATE');
    expect(updates.slice(updatesBefore.length), '(i)').toEqual([
      { operation: 'UPDATE', db_user: 'prb_migrator' },
    ]);
    // D9: a decided hold never changes.
    expect(
      await code(
        update((c) =>
          c.query(
            "update application_hold set status = 'open', decided_at = null, decided_by = null, decision_reason = null where id = $1",
            [hold],
          ),
        ),
      ),
      '(j)',
    ).toBe('23514');
    expect(await chainProblems()).toEqual({ audit_event: 0, audit_change: 0 });
  });
});

describe('R1-68 the central migration 0025_hold_check_work', () => {
  it('TC-R1-68-87 lead review N2: hold_check_work has attempts, next_attempt_at and failed_at, and prb_app may update only them and processed_at', async () => {
    await world.stateR();
    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    expect(await runCli(['migrate'], env, recordIo())).toBe(0);
    await withAdmin(world, CENTRAL, async (client) => {
      const columns = await client.query<Record<string, unknown>>(
        "select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'hold_check_work' and column_name in ('attempts', 'next_attempt_at', 'failed_at') order by column_name",
      );
      expect(columns.rows).toEqual([
        { column_name: 'attempts', data_type: 'integer', is_nullable: 'NO', column_default: '0' },
        {
          column_name: 'failed_at',
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
          column_default: null,
        },
        {
          column_name: 'next_attempt_at',
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
          column_default: null,
        },
      ]);
    });
    await withLogin(world, APP, CENTRAL, async (client) => {
      for (const column of ['processed_at', 'attempts', 'next_attempt_at', 'failed_at']) {
        const right = await client.query<{ ok: boolean }>(
          "select has_column_privilege('prb_app', 'public.hold_check_work', $1, 'UPDATE') as ok",
          [column],
        );
        expect(right.rows[0]?.ok, column).toBe(true);
      }
      for (const column of ['id', 'account_id', 'created_at']) {
        const right = await client.query<{ ok: boolean }>(
          "select has_column_privilege('prb_app', 'public.hold_check_work', $1, 'UPDATE') as ok",
          [column],
        );
        expect(right.rows[0]?.ok, column).toBe(false);
      }
    });
  });

  it('TC-R1-68-15 the central migration adds hold_check_work and its trigger, and a second run applies nothing', async () => {
    await world.stateR();
    const before = await testFolder('central', {}, undefined, {
      only: await filesBefore('central', CENTRAL_MIGRATION),
    });
    await migrateCentral({ url: world.migratorUrl, migrationsDir: before });

    const env = { MIGRATION_DATABASE_URL: world.migratorUrl };
    const first = recordIo();
    expect(await runCli(['migrate'], env, first)).toBe(0);
    // The new file and each later central file (R1-25 0026) apply in this run.
    const fromNew = (await readdir(DIRS.central)).filter(
      (file) => file.endsWith('.sql') && file.slice(0, -'.sql'.length) >= CENTRAL_MIGRATION,
    ).length;
    expect(first.lines).toContain(`central: applied ${String(fromNew)}`);
    expect(first.lines).toContain(`  ${CENTRAL_MIGRATION}`);
    await withAdmin(world, CENTRAL, async (client) => {
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
    });
    const second = recordIo();
    expect(await runCli(['migrate'], env, second)).toBe(0);
    expect(second.lines).toContain('central: applied 0');

    expect(await code(as(APP, CENTRAL, (c) => c.query('delete from hold_check_work')))).toBe(
      '42501',
    );
    expect(
      await code(
        as(APP, CENTRAL, (c) =>
          c.query('update hold_check_work set account_id = $1', [randomUUID()]),
        ),
      ),
    ).toBe('42501');
    await withLogin(world, APP, CENTRAL, async (client) => {
      const right = await client.query<{ ok: boolean }>(
        "select has_column_privilege('prb_app', 'public.hold_check_work', 'processed_at', 'UPDATE') as ok",
      );
      expect(right.rows[0]?.ok).toBe(true);
    });

    // 2 accounts, 1 entry and 1 staff account, then a link, an unlink and an update with no
    // change, each as prb_migrator.
    const c1 = a1();
    const c2 = a2();
    await withLogin(world, MIGRATOR, CENTRAL, (client) =>
      withTestActor(client, async () => {
        await insertWith(client, c1);
        await insertWith(client, c2);
      }),
    );
    const [ua, ub] = [c1.id, c2.id].sort();
    const staff = randomUUID();
    const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
    await as(MIGRATOR, CENTRAL, (c) =>
      c.query(
        "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, 'sa1@prb.example.test', 'Staff One', 'super_admin', 'active', $2, false, now(), now())",
        [staff, `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`],
      ),
    );
    const entry = randomUUID();
    await as(MIGRATOR, CENTRAL, (c) =>
      c.query(
        "insert into duplicate_entry (id, account_a, account_b, score, match_fields, status, detected_at, decided_at, decided_by, decision_reason) values ($1, $2, $3, 95, '{\"name\": true}', 'duplicate', now(), now(), $4, 'sql')",
        [entry, ua, ub, staff],
      ),
    );
    const work = async (): Promise<{ account_id: string; processed_at: Date | null }[]> =>
      withAdmin(world, CENTRAL, async (client) => {
        const result = await client.query<{ account_id: string; processed_at: Date | null }>(
          'select account_id::text as account_id, processed_at from hold_check_work order by id',
        );
        return result.rows;
      });
    const link = randomUUID();
    await as(MIGRATOR, CENTRAL, (c) =>
      c.query(
        'insert into candidate_link (id, account_a, account_b, entry_id, linked_at, linked_by) values ($1, $2, $3, $4, now(), $5)',
        [link, ua, ub, entry, staff],
      ),
    );
    const pair = [
      { account_id: ua, processed_at: null },
      { account_id: ub, processed_at: null },
    ];
    expect(await work()).toEqual(pair);
    await as(MIGRATOR, CENTRAL, (c) =>
      c.query(
        "update candidate_link set unlinked_at = now(), unlinked_by = $2, unlink_reason_code = 'other', unlink_reason = 'sql' where id = $1",
        [link, staff],
      ),
    );
    expect(await work()).toEqual([...pair, ...pair]);
    await as(MIGRATOR, CENTRAL, (c) =>
      c.query('update candidate_link set unlinked_at = unlinked_at where id = $1', [link]),
    );
    expect(await work()).toHaveLength(4);
  });
});
