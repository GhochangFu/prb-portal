// R1-29 central migration 0012_drive_config_publish: the stored test candidate set of a version
// (insert-only), the publish state of each version, the re-check of the applications for a
// corrigendum and its items. prb_app reads the 4 tables and writes only the publish and the
// re-check tables (never a version or a test set); prb_read has no right. The migration runner adds
// the audit triggers. @prb/db cannot import @prb/audit (that package has @prb/db as a dependency):
// the chain check of R1-03 is the same SQL compare as in duplicate-check.test.ts.
//
// 1 world for the file, in the state G3 of the test-case file in table form: 2 staff accounts
// (SA1, SA2), the drive kp_cons_2024 with the versions 1 and 2 and their test sets, version 1
// `published`, version 2 `awaiting_recheck`, 1 open re-check (1 to 2) with 1 item. The tests run in
// file order. Only the last test commits a change (the superuser update of TC-R1-29-60); each other
// statement runs in a transaction that is rolled back.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import { rejection } from './support/errors.js';
import { APP_PASSWORD, startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE = 'kp_cons_2024';
const APP = { user: 'prb_app', password: APP_PASSWORD };
const TABLES = [
  'drive_config_test_set',
  'drive_config_publish',
  'drive_config_recheck',
  'drive_config_recheck_item',
];
const CANDIDATES = '{"candidates":[{"id":"t_full","expect":"eligible"}]}';

// column, type, null allowed (in the order of the table)
const COLUMNS: Record<string, [string, string, boolean][]> = {
  drive_config_test_set: [
    ['drive_code', 'text', false],
    ['version', 'integer', false],
    ['candidates', 'text', false],
    ['open_points', 'text', true],
    ['recorded_at', 'timestamp with time zone', false],
  ],
  drive_config_publish: [
    ['drive_code', 'text', false],
    ['version', 'integer', false],
    ['state', 'text', false],
    ['content_hash', 'text', false],
    ['prepared_by', 'uuid', false],
    ['prepared_at', 'timestamp with time zone', false],
    ['decided_by', 'uuid', true],
    ['decided_at', 'timestamp with time zone', true],
    ['refusal_reason', 'text', true],
    ['published_by', 'uuid', true],
    ['published_at', 'timestamp with time zone', true],
    ['live_at', 'timestamp with time zone', true],
    ['superseded_at', 'timestamp with time zone', true],
  ],
  drive_config_recheck: [
    ['id', 'bigint', false],
    ['drive_code', 'text', false],
    ['from_version', 'integer', false],
    ['to_version', 'integer', false],
    ['state', 'text', false],
    ['made_at', 'timestamp with time zone', false],
    ['checked', 'integer', false],
    ['not_eligible', 'integer', false],
    ['fee_changed', 'integer', false],
    ['other_version', 'integer', false],
    ['marker_count', 'integer', false],
    ['marker_last_id', 'text', true],
    ['decided_by', 'uuid', true],
    ['decided_at', 'timestamp with time zone', true],
    ['reason', 'text', true],
  ],
  drive_config_recheck_item: [
    ['recheck_id', 'bigint', false],
    ['application_id', 'text', false],
    ['kind', 'text', false],
    ['status', 'text', false],
    ['channel', 'text', true],
    ['age_result', 'text', true],
    ['failed_rules', 'jsonb', true],
    ['old_fee_paise', 'bigint', true],
    ['old_fee_code', 'text', true],
    ['new_fee_paise', 'bigint', true],
    ['new_fee_code', 'text', true],
    ['difference_paise', 'bigint', true],
  ],
};

// The primary key columns of each table: the arguments of the trigger audit_row.
const KEYS: Record<string, string[]> = {
  drive_config_test_set: ['drive_code', 'version'],
  drive_config_publish: ['drive_code', 'version'],
  drive_config_recheck: ['id'],
  drive_config_recheck_item: ['recheck_id', 'application_id', 'kind'],
};

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// The content of a version (synthetic; only its hash and size matter here).
function contentOf(version: number): string {
  return `{"driveCode":"${DRIVE}","version":${String(version)}}`;
}

interface Failure {
  code: unknown;
  message: unknown;
  constraint: unknown;
}

// The SQLSTATE, the message and the constraint of a rejected query.
async function failure(promise: Promise<unknown>): Promise<Failure> {
  const error = await rejection(promise);
  const field = (name: string): unknown =>
    typeof error === 'object' && error !== null && name in error
      ? (error as Record<string, unknown>)[name]
      : undefined;
  return { code: field('code'), message: field('message'), constraint: field('constraint') };
}

type Run = (client: pg.Client) => Promise<unknown>;

// A read of each table, in the order of TABLES.
const SELECTS: Run[] = [
  (c) => c.query('select * from drive_config_test_set'),
  (c) => c.query('select * from drive_config_publish'),
  (c) => c.query('select * from drive_config_recheck'),
  (c) => c.query('select * from drive_config_recheck_item'),
];

// begin, the audit context of the test (prb.actor_id staff-test, prb.reason test), an optional
// role, the statements, then rollback (or commit when `commit` is true).
async function inTx<T>(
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
function refusedIn(
  client: pg.Client,
  statement: Run,
  options: { role?: 'prb_read' } = {},
): Promise<Failure> {
  return inTx(client, (c) => failure(statement(c)), options);
}

let world: World;
let sa1: string;
let sa2: string;
let recheckId: string;

function withCentral<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, CENTRAL, fn);
}

function asApp<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withLogin(world, APP, CENTRAL, fn);
}

function insertStaff(client: pg.Client, id: string, email: string, name: string): Promise<unknown> {
  const b64 = (n: number): string => randomBytes(n).toString('base64').replace(/=+$/, '');
  return client.query(
    "insert into staff_account (id, email, name, role, status, password_hash, password_must_change, created_at, updated_at) values ($1, $2, $3, 'super_admin', 'active', $4, false, now(), now())",
    [id, email, name, `$argon2id$v=19$m=19456,t=2,p=1$${b64(16)}$${b64(32)}`],
  );
}

function insertVersion(client: pg.Client, version: number): Promise<unknown> {
  const content = contentOf(version);
  return client.query(
    'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
    [DRIVE, version, sha256(content), content, `${DRIVE}.v${String(version)}`],
  );
}

function insertTestSet(client: pg.Client, version: number): Promise<unknown> {
  return client.query(
    'insert into drive_config_test_set (drive_code, version, candidates, open_points) values ($1, $2, $3, null)',
    [DRIVE, version, CANDIDATES],
  );
}

function insertItem(client: pg.Client, applicationId: string): Promise<unknown> {
  return client.query(
    "insert into drive_config_recheck_item (recheck_id, application_id, kind, status, channel, age_result, failed_rules) values ($1, $2, 'not_eligible', 'submitted', 'online', 'above_max', '[\"age\"]')",
    [recheckId, applicationId],
  );
}

function insertRecheck(client: pg.Client): Promise<pg.QueryResult<{ id: string }>> {
  return client.query<{ id: string }>(
    "insert into drive_config_recheck (drive_code, from_version, to_version, state, made_at, checked, not_eligible, fee_changed, other_version, marker_count, marker_last_id) values ($1, 1, 2, 'awaiting_approval', now(), 6, 1, 0, 0, 6, 'A-0006') returning id::text as id",
    [DRIVE],
  );
}

// The state of each publish row of the drive, in version order.
async function publishStates(): Promise<[number, string][]> {
  return withCentral(async (client) => {
    const result = await client.query<{ version: number; state: string }>(
      'select version, state from drive_config_publish where drive_code = $1 order by version',
      [DRIVE],
    );
    return result.rows.map((r) => [r.version, r.state]);
  });
}

// The chain check of R1-03 in SQL (as duplicate-check.test.ts): after audit_link, each row has a
// seq, the seq numbers are 1 to n with no gap, the prev_hash of each row is the hash of the row
// before (64 zeros for seq 1), and the hash of each row is audit_row_hash of the row. The result
// is the number of bad rows.
async function chainProblems(): Promise<Record<string, number>> {
  await withLogin(world, APP, CENTRAL, async (client) => {
    await client.query("select audit_link('audit_event'), audit_link('audit_change')");
  });
  return withCentral(async (client) => {
    await client.query("set timezone = 'UTC'");
    const result = await client.query<{ event: number; change: number }>(
      "select (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_event', pg_catalog.to_jsonb(t)) as expected from audit_event t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as event, (select count(*)::int from (select t.seq, t.hash, t.prev_hash, pg_catalog.lag(t.hash) over (order by t.seq) as before, pg_catalog.row_number() over (order by t.seq) as n, audit_row_hash('audit_change', pg_catalog.to_jsonb(t)) as expected from audit_change t) r where r.seq is null or r.seq <> r.n or r.hash <> r.expected or r.prev_hash <> coalesce(r.before, repeat('0', 64))) as change",
    );
    const row = result.rows[0];
    return { audit_event: row?.event ?? -1, audit_change: row?.change ?? -1 };
  });
}

beforeAll(async () => {
  world = await startWorld();
  await world.drives(DRIVE);
  sa1 = randomUUID();
  sa2 = randomUUID();
  // G3 in table form, written by the superuser with the audit context.
  await withCentral((client) =>
    inTx(
      client,
      async (c) => {
        await insertStaff(c, sa1, 'sa1@prb.example.test', 'RINA DAS');
        await insertStaff(c, sa2, 'sa2@prb.example.test', 'TAPAS GHOSH');
        for (const version of [1, 2]) {
          await insertVersion(c, version);
          await insertTestSet(c, version);
        }
        await c.query(
          "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, published_by, published_at, live_at) values ($1, 1, 'published', $2, $3, now(), $4, now(), $3, now(), now())",
          [DRIVE, sha256(contentOf(1)), sa1, sa2],
        );
        await c.query(
          "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, published_by, published_at) values ($1, 2, 'awaiting_recheck', $2, $3, now(), $4, now(), $3, now())",
          [DRIVE, sha256(contentOf(2)), sa1, sa2],
        );
        const recheck = await insertRecheck(c);
        recheckId = recheck.rows[0]?.id ?? '';
        await insertItem(c, 'A-0003');
      },
      { commit: true },
    ),
  );
});

afterAll(async () => {
  await world.stop();
});

describe('R1-29 the central tables of the configuration publish', () => {
  it('TC-R1-29-60 (shape) columns, indexes and triggers', async () => {
    expect(await publishStates()).toEqual([
      [1, 'published'],
      [2, 'awaiting_recheck'],
    ]);

    await withCentral(async (client) => {
      for (const table of TABLES) {
        const columns = await client.query<{ name: string; type: string; nullable: boolean }>(
          "select column_name as name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
          [table],
        );
        expect(
          columns.rows.map((r) => [r.name, r.type, r.nullable]),
          table,
        ).toEqual(COLUMNS[table]);

        const triggers = await client.query<{ name: string; enabled: string; args: string }>(
          'select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, \'hex\') as args from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname collate "C"',
          [`public.${table}`],
        );
        const args = (hex: string): string[] =>
          Buffer.from(hex, 'hex')
            .toString('utf8')
            .split('\0')
            .filter((a) => a !== '');
        const expected: [string, string, string[]][] = [
          ['audit_delete_guard', 'O', []],
          ['audit_row', 'O', KEYS[table] ?? []],
          ['audit_truncate', 'O', []],
        ];
        if (table === 'drive_config_test_set') {
          expected.push(['drive_config_test_set_insert_only', 'O', []]);
        }
        expect(
          triggers.rows.map((r) => [r.name, r.enabled, args(r.args)]),
          table,
        ).toEqual(expected);
      }

      const indexes = await client.query<{ name: string }>(
        "select indexname as name from pg_indexes where schemaname = 'public' and indexname in ('drive_config_publish_one_published', 'drive_config_publish_one_in_progress', 'drive_config_recheck_one_open') order by indexname",
      );
      expect(indexes.rows.map((r) => r.name)).toEqual([
        'drive_config_publish_one_in_progress',
        'drive_config_publish_one_published',
        'drive_config_recheck_one_open',
      ]);

      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);

      const cases: [string, Run, string, string][] = [
        [
          'a second published row for 1 drive',
          (c) =>
            c.query(
              "update drive_config_publish set state = 'published' where drive_code = $1 and version = 2",
              [DRIVE],
            ),
          '23505',
          'drive_config_publish_one_published',
        ],
        [
          'a second in-progress row for 1 drive',
          (c) =>
            c.query(
              "update drive_config_publish set state = 'prepared' where drive_code = $1 and version = 1",
              [DRIVE],
            ),
          '23505',
          'drive_config_publish_one_in_progress',
        ],
        [
          'a second awaiting_approval row for 1 drive and version',
          insertRecheck,
          '23505',
          'drive_config_recheck_one_open',
        ],
        [
          "the state 'live'",
          (c) =>
            c.query(
              "update drive_config_publish set state = 'live' where drive_code = $1 and version = 1",
              [DRIVE],
            ),
          '23514',
          'drive_config_publish_state_check',
        ],
        [
          "the application_id x'--",
          (c) => insertItem(c, "x'--"),
          '23514',
          'drive_config_recheck_item_application_id_check',
        ],
      ];
      for (const [label, statement, code, constraint] of cases) {
        const refused = await refusedIn(client, statement);
        expect(refused.code, label).toBe(code);
        expect(refused.constraint, label).toBe(constraint);
      }

      // The test set accepts INSERT only, also for the superuser with the audit context.
      const insertOnly: [string, Run][] = [
        ['update', (c) => c.query("update drive_config_test_set set open_points = 'x'")],
        ['delete', (c) => c.query('delete from drive_config_test_set')],
        ['truncate', (c) => c.query('truncate drive_config_test_set')],
      ];
      for (const [label, statement] of insertOnly) {
        const refused = await refusedIn(client, statement);
        expect(refused.code, label).toBe('42501');
        expect(refused.message, label).toBe('drive_config_test_set_is_insert_only');
      }
    });

    expect(await publishStates()).toEqual([
      [1, 'published'],
      [2, 'awaiting_recheck'],
    ]);
  });

  it('TC-R1-29-59 (c) prb_app cannot write a version or a test set', async () => {
    // The 2 rows are valid: the superuser can insert them (rolled back).
    await withCentral((client) =>
      inTx(client, async (c) => {
        await insertVersion(c, 3);
        await insertTestSet(c, 3);
      }),
    );

    await asApp(async (app) => {
      const version = await refusedIn(app, (c) => insertVersion(c, 3));
      expect(version.code, 'drive_config_version').toBe('42501');
      expect(String(version.message), 'drive_config_version').toContain('permission denied');
      const set = await refusedIn(app, (c) => insertTestSet(c, 3));
      expect(set.code, 'drive_config_test_set').toBe('42501');
      expect(String(set.message), 'drive_config_test_set').toContain('permission denied');
    });

    const versions = await withCentral(async (client) => {
      const result = await client.query<{ version: number }>(
        'select version from drive_config_test_set where drive_code = $1 order by version',
        [DRIVE],
      );
      return result.rows.map((r) => r.version);
    });
    expect(versions).toEqual([1, 2]);
  });

  it('TC-R1-29-60 rights, check constraint, owner, and a direct SQL change is audited (Review Focus line 3)', async () => {
    await asApp(async (app) => {
      // prb_app can read each table and write the rows of the publish and the re-check (the
      // later store code needs it; rolled back).
      await inTx(app, async (c) => {
        for (const statement of SELECTS) await statement(c);
        await c.query(
          "update drive_config_publish set refusal_reason = 'Not as the order' where drive_code = $1 and version = 2",
          [DRIVE],
        );
        await c.query("update drive_config_recheck set state = 'stale' where id = $1", [recheckId]);
        await insertItem(c, 'A-0004');
      });

      const writes: [string, Run][] = [
        ['drive_config_publish delete', (c) => c.query('delete from drive_config_publish')],
        ['drive_config_publish truncate', (c) => c.query('truncate drive_config_publish')],
        ['drive_config_recheck delete', (c) => c.query('delete from drive_config_recheck')],
        ['drive_config_recheck truncate', (c) => c.query('truncate drive_config_recheck')],
        [
          'drive_config_recheck_item delete',
          (c) => c.query('delete from drive_config_recheck_item'),
        ],
        [
          'drive_config_recheck_item truncate',
          (c) => c.query('truncate drive_config_recheck_item'),
        ],
      ];
      for (const [label, statement] of writes) {
        const refused = await refusedIn(app, statement);
        expect(refused.code, label).toBe('42501');
        expect(String(refused.message), label).toContain('permission denied');
      }
      const twoPersons = await refusedIn(app, (c) =>
        c.query('update public.drive_config_publish set decided_by = prepared_by'),
      );
      expect(twoPersons.code).toBe('23514');
      expect(twoPersons.constraint).toBe('drive_config_publish_two_persons');
    });

    await withCentral(async (client) => {
      for (const [index, statement] of SELECTS.entries()) {
        const read = await refusedIn(client, statement, { role: 'prb_read' });
        expect(read.code, TABLES[index]).toBe('42501');
      }

      const owners = await client.query<{ tablename: string; tableowner: string }>(
        "select tablename, tableowner from pg_tables where schemaname = 'public' and tablename = any($1::text[]) order by tablename",
        [TABLES],
      );
      expect(owners.rows.map((r) => [r.tablename, r.tableowner])).toEqual(
        [...TABLES].sort().map((table) => [table, 'prb_owner']),
      );
    });

    // A direct SQL change by the superuser: version 1 superseded, version 2 published.
    const superuser = decodeURIComponent(new URL(world.adminUrl).username);
    const before = await withCentral(async (client) => {
      const result = await client.query<{ id: string }>(
        'select coalesce(max(id), 0)::text as id from audit_change',
      );
      return result.rows[0]?.id ?? '0';
    });
    await withCentral((client) =>
      inTx(
        client,
        async (c) => {
          await c.query(
            "update public.drive_config_publish set state = 'superseded', superseded_at = now() where drive_code = $1 and version = 1",
            [DRIVE],
          );
          await c.query(
            "update public.drive_config_publish set state = 'published' where version = 2",
          );
        },
        { commit: true },
      ),
    );
    expect(await publishStates()).toEqual([
      [1, 'superseded'],
      [2, 'published'],
    ]);

    const changes = await withCentral(async (client) => {
      const result = await client.query<{
        operation: string;
        db_user: string;
        row_key: Record<string, unknown>;
        old_state: string | null;
        new_state: string | null;
      }>(
        "select operation, db_user, row_key, old_row ->> 'state' as old_state, new_row ->> 'state' as new_state from audit_change where table_name = 'drive_config_publish' and id > $1::bigint order by id",
        [before],
      );
      return result.rows;
    });
    expect(changes).toEqual([
      {
        operation: 'UPDATE',
        db_user: superuser,
        row_key: { drive_code: DRIVE, version: 1 },
        old_state: 'published',
        new_state: 'superseded',
      },
      {
        operation: 'UPDATE',
        db_user: superuser,
        row_key: { drive_code: DRIVE, version: 2 },
        old_state: 'awaiting_recheck',
        new_state: 'published',
      },
    ]);
    expect(await chainProblems()).toEqual({ audit_event: 0, audit_change: 0 });
  });
});
