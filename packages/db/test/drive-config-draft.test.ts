// R1-108 central migration 0037_drive_config_draft (TC-R1-108-05): the draft of a drive
// configuration, its test candidate set and its writers. Only prb_admin (the admin group of the
// API) has rights on the 3 tables. The trigger drive_config_draft_writer_set writes the writer rows
// and refuses a draft whose last writer is not the person of the audit context. packages/db has no
// API: the rows are made by SQL. 0038_drive_config_record adds the states sent and recorded, 2 guards
// and 2 column rights; drive-config-record.test.ts has the rules of the guards.
//
// 1 world for the file: 2 staff accounts (SA1, SA2) and the draft D1 of SA1 with its test set, made
// by prb_admin. Each other statement runs in a transaction that is rolled back.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withAdmin, withLogin } from './support/clients.js';
import {
  APP,
  CENTRAL,
  failure,
  inTx,
  insertStaff,
  sha256,
  type Failure,
  type Run,
} from './support/publish-rows.js';
import {
  ADMIN_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  startWorld,
  type World,
} from './support/world.js';

const ADMIN = { user: 'prb_admin', password: ADMIN_PASSWORD };
const MIGRATOR = { user: 'prb_migrator', password: MIGRATOR_PASSWORD };
const OTP_DIR = { user: 'prb_otp_dir', password: OTP_DIR_PASSWORD };
const DRAFT = 'drive_config_draft';
const TEST_SET = 'drive_config_draft_test_set';
const WRITER = 'drive_config_draft_writer';
const TABLES = [DRAFT, TEST_SET, WRITER];
const SA1 = randomUUID();
const SA2 = randomUUID();
const CONFIG = '{"driveCode":"kp_cons_2027","version":1}';
const HASH = sha256('source');
const MISMATCH = { code: '42501', message: 'drive_config_draft_actor_mismatch' };

// column, type, null allowed, default (in the order of the table)
const COLUMNS: Record<string, [string, string, boolean, string | null][]> = {
  drive_config_draft: [
    ['id', 'uuid', false, 'gen_random_uuid()'],
    ['drive_code', 'text', false, null],
    ['version', 'integer', false, null],
    ['state', 'text', false, "'open'::text"],
    ['revision', 'integer', false, '1'],
    ['config', 'text', false, null],
    ['source_drive_code', 'text', false, null],
    ['source_version', 'integer', false, null],
    ['source_content_hash', 'text', false, null],
    ['created_by', 'uuid', false, null],
    ['created_at', 'timestamp with time zone', false, 'now()'],
    ['updated_by', 'uuid', false, null],
    ['updated_at', 'timestamp with time zone', false, 'now()'],
  ],
  drive_config_draft_test_set: [
    ['draft_id', 'uuid', false, null],
    ['candidates', 'text', false, null],
    ['open_points', 'text', true, null],
  ],
  drive_config_draft_writer: [
    ['draft_id', 'uuid', false, null],
    ['staff_id', 'uuid', false, null],
    ['added_at', 'timestamp with time zone', false, 'now()'],
  ],
};

const CONSTRAINTS: Record<string, string[]> = {
  drive_config_draft: [
    'drive_config_draft_config_check',
    'drive_config_draft_created_by_fkey',
    'drive_config_draft_drive_code_check',
    'drive_config_draft_pkey',
    'drive_config_draft_revision_check',
    'drive_config_draft_source_content_hash_check',
    'drive_config_draft_source_drive_code_check',
    'drive_config_draft_source_version_check',
    'drive_config_draft_state_check',
    'drive_config_draft_updated_by_fkey',
    'drive_config_draft_version_check',
  ],
  drive_config_draft_test_set: [
    'drive_config_draft_test_set_candidates_check',
    'drive_config_draft_test_set_draft_id_fkey',
    'drive_config_draft_test_set_open_points_check',
    'drive_config_draft_test_set_pkey',
  ],
  drive_config_draft_writer: [
    'drive_config_draft_writer_draft_id_fkey',
    'drive_config_draft_writer_pkey',
    'drive_config_draft_writer_staff_id_fkey',
  ],
};

// The primary key columns of each table: the arguments of the trigger audit_row.
const KEYS: Record<string, string[]> = {
  drive_config_draft: ['id'],
  drive_config_draft_test_set: ['draft_id'],
  drive_config_draft_writer: ['draft_id', 'staff_id'],
};

// The triggers that are not audit triggers.
const OTHER_TRIGGERS: Record<string, string[]> = {
  drive_config_draft: ['drive_config_draft_guard', 'drive_config_draft_writer_set'],
  drive_config_draft_test_set: ['drive_config_draft_test_set_guard'],
};

interface Draft {
  driveCode: string;
  version: number;
  config: string;
  sourceContentHash: string;
  createdBy: string;
  updatedBy: string;
}

// Only the columns of the insert right of prb_admin.
async function insertDraft(client: pg.Client, change: Partial<Draft> = {}): Promise<string> {
  const draft: Draft = {
    driveCode: 'kp_new_2027',
    version: 1,
    config: CONFIG,
    sourceContentHash: HASH,
    createdBy: SA1,
    updatedBy: SA1,
    ...change,
  };
  const result = await client.query<{ id: string }>(
    "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by) values ($1, $2, $3, 'kp_cons_2024', 1, $4, $5, $6) returning id",
    [
      draft.driveCode,
      draft.version,
      draft.config,
      draft.sourceContentHash,
      draft.createdBy,
      draft.updatedBy,
    ],
  );
  return result.rows[0]?.id ?? '';
}

function insertTestSet(
  client: pg.Client,
  draftId: string,
  candidates = '{"candidates":[]}',
): Promise<unknown> {
  return client.query(
    'insert into drive_config_draft_test_set (draft_id, candidates, open_points) values ($1, $2, null)',
    [draftId, candidates],
  );
}

let world: World;
let d1: string;

// A transaction with the audit context of a staff member. It is rolled back, or committed when
// `commit` is true.
async function inActor<T>(
  client: pg.Client,
  actorId: string,
  fn: (client: pg.Client) => Promise<T>,
  options: { commit?: boolean } = {},
): Promise<T> {
  return inTx(
    client,
    async (c) => {
      await c.query("select set_config('prb.actor_id', $1, true)", [actorId]);
      return fn(c);
    },
    options,
  );
}

function refusedAs(client: pg.Client, actorId: string, statement: Run): Promise<Failure> {
  return inActor(client, actorId, (c) => failure(statement(c)));
}

async function writersOf(client: pg.Client, draftId: string): Promise<string[]> {
  const result = await client.query<{ staff_id: string }>(
    'select staff_id from drive_config_draft_writer where draft_id = $1 order by added_at, staff_id',
    [draftId],
  );
  return result.rows.map((row) => row.staff_id).sort();
}

// Each row of the 3 tables.
async function snapshot(): Promise<unknown> {
  return withAdmin(world, CENTRAL, async (client) => {
    const result = await client.query<{ rows: unknown }>(
      "select jsonb_build_object('draft', (select jsonb_agg(to_jsonb(t) order by t.id) from drive_config_draft t), 'test_set', (select jsonb_agg(to_jsonb(t) order by t.draft_id) from drive_config_draft_test_set t), 'writer', (select jsonb_agg(to_jsonb(t) order by t.draft_id, t.staff_id) from drive_config_draft_writer t)) as rows",
    );
    return result.rows[0]?.rows;
  });
}

beforeAll(async () => {
  world = await startWorld();
  await world.stateC();
  await withAdmin(world, CENTRAL, (client) =>
    inTx(
      client,
      async (c) => {
        await insertStaff(c, SA1, 'sa1@prb.example.test', 'RINA DAS');
        await insertStaff(c, SA2, 'sa2@prb.example.test', 'TAPAS GHOSH');
      },
      { commit: true },
    ),
  );
  await withLogin(world, ADMIN, CENTRAL, (client) =>
    inActor(
      client,
      SA1,
      async (c) => {
        d1 = await insertDraft(c, { driveCode: 'kp_cons_2027' });
        await insertTestSet(c, d1);
      },
      { commit: true },
    ),
  );
});

afterAll(async () => {
  await world.stop();
});

describe('R1-108 the draft tables of the drive configuration', () => {
  it('TC-R1-108-05 (shape) columns, constraints, owner, triggers and the writer function', async () => {
    await withAdmin(world, CENTRAL, async (client) => {
      for (const table of TABLES) {
        const columns = await client.query<{
          name: string;
          type: string;
          nullable: boolean;
          def: string | null;
        }>(
          "select column_name as name, data_type as type, is_nullable = 'YES' as nullable, column_default as def from information_schema.columns where table_schema = 'public' and table_name = $1 order by ordinal_position",
          [table],
        );
        expect(
          columns.rows.map((r) => [r.name, r.type, r.nullable, r.def]),
          table,
        ).toEqual(COLUMNS[table]);

        // Not the NOT NULL constraints, which PostgreSQL 18 also lists.
        const constraints = await client.query<{ name: string }>(
          "select conname::text as name from pg_constraint where conrelid = $1::regclass and contype <> 'n'",
          [`public.${table}`],
        );
        expect(constraints.rows.map((r) => r.name).sort(), table).toEqual(CONSTRAINTS[table]);

        const owner = await client.query(
          'select pg_get_userbyid(relowner)::text as owner from pg_class where oid = $1::regclass',
          [`public.${table}`],
        );
        expect(owner.rows, table).toEqual([{ owner: 'prb_owner' }]);

        const triggers = await client.query<{ name: string; enabled: string; args: string }>(
          'select t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, \'hex\') as args from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal order by t.tgname collate "C"',
          [`public.${table}`],
        );
        const args = (hex: string): string[] =>
          Buffer.from(hex, 'hex')
            .toString('utf8')
            .split('\0')
            .filter((a) => a !== '');
        expect(
          triggers.rows.map((r) => [r.name, r.enabled, args(r.args)]),
          table,
        ).toEqual([
          ['audit_delete_guard', 'O', []],
          ['audit_row', 'O', KEYS[table]],
          ['audit_truncate', 'O', []],
          ...(OTHER_TRIGGERS[table] ?? []).map((name) => [name, 'O', []]),
        ]);
      }
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);

      const index = await client.query<{ def: string }>(
        "select indexdef as def from pg_indexes where indexname = 'drive_config_draft_one_open_key'",
      );
      expect(index.rows).toEqual([
        {
          def: "CREATE UNIQUE INDEX drive_config_draft_one_open_key ON public.drive_config_draft USING btree (drive_code) WHERE (state = ANY (ARRAY['open'::text, 'sent'::text]))",
        },
      ]);

      // tgtype 21: after insert or update, for each row.
      const trigger = await client.query(
        "select t.tgtype::int as type, p.proname::text as fn, t.tgqual is null as always, t.tgattr::text as columns from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.drive_config_draft'::regclass and t.tgname = 'drive_config_draft_writer_set'",
      );
      expect(trigger.rows).toEqual([
        { type: 21, fn: 'drive_config_draft_writer_set', always: true, columns: '' },
      ]);

      const fn = await client.query(
        "select pg_get_userbyid(p.proowner)::text as owner, p.prosecdef as definer, p.proconfig as config, array(select r.role from (values ('public'), ('prb_app'), ('prb_admin'), ('prb_read'), ('prb_otp_dir')) as r(role) where has_function_privilege(r.role, p.oid, 'EXECUTE')) as execute from pg_proc p where p.oid = to_regprocedure('public.drive_config_draft_writer_set()')",
      );
      const states = await client.query(
        "select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'drive_config_draft_state_check'",
      );
      expect(states.rows).toEqual([
        {
          def: "CHECK ((state = ANY (ARRAY['open'::text, 'sent'::text, 'recorded'::text, 'discarded'::text])))",
        },
      ]);

      expect(fn.rows).toEqual([
        {
          owner: 'prb_owner',
          definer: true,
          config: ['search_path=pg_catalog, pg_temp'],
          execute: [],
        },
      ]);
    });
  });

  it('TC-R1-108-05 (other logins) prb_app, prb_read and prb_otp_dir have no right', async () => {
    const before = await snapshot();
    const statements: [string, string, Run][] = [
      [DRAFT, 'select', (c) => c.query('select id from drive_config_draft')],
      [DRAFT, 'insert', (c) => insertDraft(c)],
      [DRAFT, 'update', (c) => c.query("update drive_config_draft set state = 'discarded'")],
      [TEST_SET, 'select', (c) => c.query('select draft_id from drive_config_draft_test_set')],
      [TEST_SET, 'insert', (c) => insertTestSet(c, d1)],
      [
        TEST_SET,
        'update',
        (c) => c.query("update drive_config_draft_test_set set candidates = 'x'"),
      ],
      [WRITER, 'select', (c) => c.query('select draft_id from drive_config_draft_writer')],
      [
        WRITER,
        'insert',
        (c) =>
          c.query('insert into drive_config_draft_writer (draft_id, staff_id) values ($1, $2)', [
            d1,
            SA2,
          ]),
      ],
      [WRITER, 'update', (c) => c.query('update drive_config_draft_writer set added_at = now()')],
    ];
    const check = async (client: pg.Client, login: string, role?: 'prb_read'): Promise<void> => {
      for (const [table, label, statement] of statements) {
        const refused = await inTx(
          client,
          async (c) => {
            await c.query("select set_config('prb.actor_id', $1, true)", [SA1]);
            return failure(statement(c));
          },
          role === undefined ? {} : { role },
        );
        expect(refused, `${login} ${label} ${table}`).toMatchObject({
          code: '42501',
          message: `permission denied for table ${table}`,
        });
      }
    };
    await withLogin(world, APP, CENTRAL, (client) => check(client, 'prb_app'));
    await withLogin(world, OTP_DIR, CENTRAL, (client) => check(client, 'prb_otp_dir'));
    // prb_read has no login.
    await withAdmin(world, CENTRAL, (client) => check(client, 'prb_read', 'prb_read'));
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-108-05 (prb_admin) only the rights of the migration, with an audit context', async () => {
    const before = await snapshot();
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      // No audit context: the right permits the statement, and the audit trigger refuses it.
      const noContext: Run[] = [
        (c) => insertDraft(c),
        (c) => c.query("update drive_config_draft set state = 'discarded'"),
      ];
      for (const statement of noContext) {
        expect(await failure(statement(admin))).toMatchObject({
          code: '42501',
          message: 'audit_context_missing',
        });
      }

      // The rights that it has.
      await inActor(admin, SA1, async (c) => {
        const id = await insertDraft(c);
        await insertTestSet(c, id);
        const updated = await c.query(
          "update drive_config_draft set config = '{}', revision = revision + 1, updated_by = $2, updated_at = now(), state = 'discarded' where id = $1 returning revision, state, config",
          [id, SA1],
        );
        expect(updated.rows).toEqual([{ revision: 2, state: 'discarded', config: '{}' }]);
        expect((await c.query('select * from drive_config_draft')).rows).toHaveLength(2);
        expect((await c.query('select * from drive_config_draft_test_set')).rows).toHaveLength(2);
        expect((await c.query('select * from drive_config_draft_writer')).rows).toHaveLength(2);
      });
      // 0038: the right to move a draft to a new version and to accept changed results.
      await inActor(admin, SA1, async (c) => {
        const moved = await c.query(
          "update drive_config_draft set version = 2, config = '{}', revision = revision + 1 where id = $1",
          [d1],
        );
        expect(moved.rowCount).toBe(1);
        const accepted = await c.query(
          "update drive_config_draft_test_set set candidates = 'x' where draft_id = $1",
          [d1],
        );
        expect(accepted.rowCount).toBe(1);
      });
      // The guard refuses a new version with the same revision, and a send with no request.
      const guarded: [Run, string][] = [
        [(c) => c.query('update drive_config_draft set version = 2'), 'drive_config_draft_version'],
        [
          (c) => c.query("update drive_config_draft set state = 'sent'"),
          'drive_config_draft_state',
        ],
      ];
      for (const [statement, message] of guarded) {
        expect(await refusedAs(admin, SA1, statement)).toMatchObject({ code: '42501', message });
      }
    });

    // Each refused statement, and the statements that make it possible for the migration login.
    const noChildren: Run = async (c) => {
      await c.query('delete from drive_config_draft_test_set');
      await c.query('delete from drive_config_draft_writer');
    };
    const refused: [string, string, Run, Run?][] = [
      [DRAFT, 'delete', (c) => c.query('delete from drive_config_draft'), noChildren],
      [DRAFT, 'truncate', (c) => c.query('truncate drive_config_draft cascade')],
      [
        DRAFT,
        'update id',
        (c) => c.query('update drive_config_draft set id = gen_random_uuid()'),
        noChildren,
      ],
      [
        DRAFT,
        'update drive_code',
        (c) => c.query("update drive_config_draft set drive_code = 'kp_x'"),
      ],
      [
        DRAFT,
        'update source_drive_code',
        (c) => c.query("update drive_config_draft set source_drive_code = 'kp_x'"),
      ],
      [
        DRAFT,
        'update source_version',
        (c) => c.query('update drive_config_draft set source_version = 2'),
      ],
      [
        DRAFT,
        'update source_content_hash',
        (c) => c.query("update drive_config_draft set source_content_hash = repeat('0', 64)"),
      ],
      [
        DRAFT,
        'update created_by',
        (c) => c.query('update drive_config_draft set created_by = created_by'),
      ],
      [
        DRAFT,
        'update created_at',
        (c) => c.query('update drive_config_draft set created_at = now()'),
      ],
      [
        DRAFT,
        'insert id',
        (c) =>
          c.query(
            "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by, id) values ('kp_new_2027', 1, '{}', 'kp_cons_2024', 1, $1, $2, $2, gen_random_uuid())",
            [HASH, SA1],
          ),
      ],
      [
        DRAFT,
        'insert revision',
        (c) =>
          c.query(
            "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by, revision) values ('kp_new_2027', 1, '{}', 'kp_cons_2024', 1, $1, $2, $2, 1)",
            [HASH, SA1],
          ),
      ],
      [
        DRAFT,
        'insert created_at',
        (c) =>
          c.query(
            "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by, created_at) values ('kp_new_2027', 1, '{}', 'kp_cons_2024', 1, $1, $2, $2, now())",
            [HASH, SA1],
          ),
      ],
      [
        DRAFT,
        'insert updated_at',
        (c) =>
          c.query(
            "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by, updated_at) values ('kp_new_2027', 1, '{}', 'kp_cons_2024', 1, $1, $2, $2, now())",
            [HASH, SA1],
          ),
      ],
      [TEST_SET, 'delete', (c) => c.query('delete from drive_config_draft_test_set')],
      [TEST_SET, 'truncate', (c) => c.query('truncate drive_config_draft_test_set')],
      [
        TEST_SET,
        'update draft_id',
        (c) => c.query('update drive_config_draft_test_set set draft_id = draft_id'),
      ],
      [
        TEST_SET,
        'update open_points',
        (c) => c.query("update drive_config_draft_test_set set open_points = 'x'"),
      ],
      [WRITER, 'delete', (c) => c.query('delete from drive_config_draft_writer')],
      [WRITER, 'truncate', (c) => c.query('truncate drive_config_draft_writer')],
      [
        WRITER,
        'update draft_id',
        (c) => c.query('update drive_config_draft_writer set draft_id = draft_id'),
      ],
      [
        WRITER,
        'update staff_id',
        (c) => c.query('update drive_config_draft_writer set staff_id = staff_id'),
      ],
      [
        WRITER,
        'update added_at',
        (c) => c.query('update drive_config_draft_writer set added_at = now()'),
      ],
      [
        WRITER,
        'insert',
        (c) =>
          c.query('insert into drive_config_draft_writer (draft_id, staff_id) values ($1, $2)', [
            d1,
            SA2,
          ]),
      ],
      [
        'drive_config_version',
        'insert',
        (c) =>
          c.query(
            "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ('kp_cons_2027', 1, $1, $2, 'kp_cons_2027.v1')",
            [sha256(CONFIG), CONFIG],
          ),
        (c) =>
          c.query(
            "insert into drive_database (drive_code, host, port, database_name, state, schema_version) values ('kp_cons_2027', 'localhost', 5432, 'prb_drive_kp_cons_2027', 'ready', '0001_platform')",
          ),
      ],
    ];
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      await withLogin(world, MIGRATOR, CENTRAL, async (migrator) => {
        for (const [table, label, statement, prepare] of refused) {
          expect(await refusedAs(admin, SA1, statement), `${table} ${label}`).toMatchObject({
            code: '42501',
            message: `permission denied for table ${table}`,
          });
          // The positive control: the same statement passes with the migration login.
          await inActor(migrator, SA1, async (c) => {
            await prepare?.(c);
            const result = (await statement(c)) as pg.QueryResult;
            if (label !== 'truncate') {
              expect(result.rowCount, `${table} ${label}`).toBeGreaterThan(0);
            }
          });
        }
      });
    });
    expect(await snapshot()).toEqual(before);
  });

  it('TC-R1-108-05 (writers) the database writes the writer rows for the person of the context', async () => {
    const before = await snapshot();
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      expect(await writersOf(admin, d1)).toEqual([SA1]);
      const save = (c: pg.Client, by: string): Promise<unknown> =>
        c.query(
          'update drive_config_draft set revision = revision + 1, updated_by = $2 where id = $1',
          [d1, by],
        );
      await inActor(admin, SA2, async (c) => {
        await save(c, SA2);
        expect(await writersOf(c, d1)).toEqual([SA1, SA2].sort());
        await save(c, SA2);
        expect(await writersOf(c, d1)).toEqual([SA1, SA2].sort());
      });
      // The ID of the context in capital letters is the same person.
      await inActor(admin, SA2.toUpperCase(), async (c) => {
        await save(c, SA2);
        expect(await writersOf(c, d1)).toEqual([SA1, SA2].sort());
      });

      const config = (c: pg.Client, by: string): Promise<unknown> =>
        c.query("update drive_config_draft set config = '{}', updated_by = $2 where id = $1", [
          d1,
          by,
        ]);
      const cases: [string, string, Run][] = [
        ['insert, other creator', SA1, (c) => insertDraft(c, { createdBy: SA2 })],
        ['insert, other last writer', SA1, (c) => insertDraft(c, { updatedBy: SA2 })],
        ['update, other last writer', SA2, (c) => config(c, SA1)],
        [
          'update without updated_by',
          SA2,
          (c) => c.query("update drive_config_draft set config = '{}' where id = $1", [d1]),
        ],
        ['update, no actor', '', (c) => config(c, SA1)],
      ];
      for (const [label, actor, statement] of cases) {
        expect(await refusedAs(admin, actor, statement), label).toMatchObject(MISMATCH);
      }
      // The positive control of the 2 kinds of statement.
      await inActor(admin, SA1, async (c) => {
        await insertDraft(c);
        await config(c, SA1);
      });
    });

    await withLogin(world, MIGRATOR, CENTRAL, async (migrator) => {
      // Only the state changes: the writers stay. The context is of SA2, the last writer is SA1.
      await inActor(migrator, SA2, async (c) => {
        const result = await c.query(
          "update drive_config_draft set state = 'discarded' where id = $1",
          [d1],
        );
        expect(result.rowCount).toBe(1);
        expect(await writersOf(c, d1)).toEqual([SA1]);
      });
      // The rule is for each login.
      expect(await failure(insertDraft(migrator))).toMatchObject(MISMATCH);
    });
    expect(await snapshot()).toEqual(before);

    await withAdmin(world, CENTRAL, async (client) => {
      const changes = await client.query(
        "select db_user, actor_id, actor_role, operation, new_row ->> 'staff_id' as staff_id from audit_change where table_name = 'drive_config_draft_writer' and row_key = jsonb_build_object('draft_id', $1::text, 'staff_id', $2::text)",
        [d1, SA1],
      );
      expect(changes.rows).toEqual([
        {
          db_user: 'prb_admin',
          actor_id: SA1,
          actor_role: 'super_admin',
          operation: 'INSERT',
          staff_id: SA1,
        },
      ]);
    });
  });

  it('TC-R1-108-05 (checks) limits, the one open draft and the keys', async () => {
    const testSet = (candidates: string): Run => {
      return async (c) => insertTestSet(c, await insertDraft(c), candidates);
    };
    const json = (bytes: number): string => `"${'x'.repeat(bytes - 2)}"`;
    await withLogin(world, ADMIN, CENTRAL, async (admin) => {
      const cases: [string, Run, string, string][] = [
        [
          'capital letters',
          (c) => insertDraft(c, { driveCode: 'KP_2027' }),
          '23514',
          'drive_config_draft_drive_code_check',
        ],
        [
          'a code of 54 characters',
          (c) => insertDraft(c, { driveCode: 'a'.repeat(54) }),
          '23514',
          'drive_config_draft_drive_code_check',
        ],
        [
          'version 0',
          (c) => insertDraft(c, { version: 0 }),
          '23514',
          'drive_config_draft_version_check',
        ],
        [
          'version 1000000',
          (c) => insertDraft(c, { version: 1_000_000 }),
          '23514',
          'drive_config_draft_version_check',
        ],
        [
          'revision 0',
          (c) => c.query('update drive_config_draft set revision = 0 where id = $1', [d1]),
          '23514',
          'drive_config_draft_revision_check',
        ],
        [
          'a configuration of 1048577 bytes',
          (c) => insertDraft(c, { config: json(1_048_577) }),
          '23514',
          'drive_config_draft_config_check',
        ],
        [
          'a hash of 63 characters',
          (c) => insertDraft(c, { sourceContentHash: HASH.slice(1) }),
          '23514',
          'drive_config_draft_source_content_hash_check',
        ],
        ['no candidates', testSet(''), '23514', 'drive_config_draft_test_set_candidates_check'],
        [
          'a second open draft',
          (c) => insertDraft(c, { driveCode: 'kp_cons_2027' }),
          '23505',
          'drive_config_draft_one_open_key',
        ],
        [
          'a second draft beside a sent one',
          async (c) => {
            await c.query(
              "insert into drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, requested_by, reason) values ($1, 'kp_cons_2027', 1, 1, $2, $2, $3, 'r')",
              [d1, HASH, SA1],
            );
            await c.query("update drive_config_draft set state = 'sent' where id = $1", [d1]);
            return insertDraft(c, { driveCode: 'kp_cons_2027' });
          },
          '23505',
          'drive_config_draft_one_open_key',
        ],
      ];
      for (const [label, statement, code, constraint] of cases) {
        expect(await refusedAs(admin, SA1, statement), label).toMatchObject({ code, constraint });
      }

      // The values at the limits pass.
      await inActor(admin, SA1, async (c) => {
        await insertDraft(c, {
          driveCode: 'a'.repeat(53),
          version: 999_999,
          config: json(1_048_576),
        });
      });
      // A discarded draft does not stop a new one.
      await inActor(admin, SA1, async (c) => {
        await c.query("update drive_config_draft set state = 'discarded' where id = $1", [d1]);
        expect(await insertDraft(c, { driveCode: 'kp_cons_2027' })).not.toBe(d1);
      });
    });
    await withLogin(world, MIGRATOR, CENTRAL, async (migrator) => {
      const unknown: Run = (c) =>
        c.query('insert into drive_config_draft_writer (draft_id, staff_id) values ($1, $2)', [
          randomUUID(),
          SA1,
        ]);
      expect(await refusedAs(migrator, SA1, unknown)).toMatchObject({
        code: '23503',
        constraint: 'drive_config_draft_writer_draft_id_fkey',
      });
      // For prb_admin the guard of 0038 refuses it first (42501).
      const live: Run = (c) => c.query("update drive_config_draft set state = 'live'");
      expect(await refusedAs(migrator, SA1, live)).toMatchObject({
        code: '23514',
        constraint: 'drive_config_draft_state_check',
      });
    });
  });
});
