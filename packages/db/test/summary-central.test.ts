// R1-04 migration 0003, central part: the 3 summary tables, their grants and their audit triggers.
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTestActor, withTestActor } from './support/actor.js';
import { historyOf, withAdmin } from './support/clients.js';
import { sqlState } from './support/errors.js';
import { startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const TABLES = ['candidate_summary', 'drive_statistic', 'drive_statistic_run'] as const;
const PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
] as const;

let world: World;

beforeAll(async () => {
  world = await startWorld();
});

afterAll(async () => {
  await world.stop();
});

function withClient<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withAdmin(world, CENTRAL, fn);
}

interface ColumnRow {
  table_name: string;
  column_name: string;
  type: string;
  nullable: boolean;
}

// table, column, type, null allowed
const COLUMNS: [string, string, string, boolean][] = [
  ['candidate_summary', 'drive_code', 'text', false],
  ['candidate_summary', 'application_id', 'bigint', false],
  ['candidate_summary', 'candidate_id', 'text', true],
  // R1-23 (central 0017): null for a draft row (a negative id).
  ['candidate_summary', 'application_no', 'text', true],
  ['candidate_summary', 'application_state', 'text', true],
  ['candidate_summary', 'payment_state', 'text', true],
  ['candidate_summary', 'current_stage', 'text', true],
  ['candidate_summary', 'changed_at', 'timestamp with time zone', false],
  ['candidate_summary', 'version', 'bigint', false],
  ['candidate_summary', 'deleted', 'boolean', false],
  ['candidate_summary', 'copied_at', 'timestamp with time zone', false],
  // R1-84 and R1-86 (central 0039): null for a draft and for a row that is not copied yet.
  ['candidate_summary', 'edit_count', 'integer', true],
  ['candidate_summary', 'config_version', 'integer', true],
  ['drive_statistic', 'id', 'bigint', false],
  ['drive_statistic', 'drive_code', 'text', false],
  ['drive_statistic', 'stage', 'text', true],
  ['drive_statistic', 'state', 'text', true],
  ['drive_statistic', 'category', 'text', true],
  ['drive_statistic', 'gender', 'text', true],
  ['drive_statistic', 'district', 'text', true],
  ['drive_statistic', 'post', 'text', true],
  ['drive_statistic', 'application_count', 'integer', false],
  ['drive_statistic_run', 'drive_code', 'text', false],
  ['drive_statistic_run', 'calculated_at', 'timestamp with time zone', false],
  ['drive_statistic_run', 'application_count', 'integer', false],
  ['drive_statistic_run', 'group_count', 'integer', false],
];

const G4 = ['application', 'draft', null, null, null, null] as const;

async function insertSummary(
  client: pg.Client,
  values: [string, string, string, string, string],
): Promise<void> {
  await client.query(
    'insert into candidate_summary (drive_code, application_id, candidate_id, application_no, version, changed_at) values ($1, $2, $3, $4, $5, now())',
    values,
  );
}

async function upsertSummary(
  client: pg.Client,
  values: [string, string, string, string],
): Promise<void> {
  await client.query(
    'insert into candidate_summary (drive_code, application_id, candidate_id, application_no, version, changed_at) values ($1, $2, $3, $4, 1, now()) on conflict (drive_code, application_id) do update set candidate_id = excluded.candidate_id',
    values,
  );
}

describe('the central summary tables', () => {
  it('TC-R1-04-01 the 3 summary tables of the central database', async () => {
    await world.drives('drive_a', 'drive_b');
    await withClient(async (client) => {
      const history = await historyOf(client);
      expect(history.map((r) => r.name)).toContain('0003_outbox_summary');

      const columns = await client.query<ColumnRow>(
        "select table_name, column_name, data_type as type, is_nullable = 'YES' as nullable from information_schema.columns where table_schema = 'public' and table_name = any($1) order by table_name, ordinal_position",
        [[...TABLES]],
      );
      expect(columns.rows.map((r) => [r.table_name, r.column_name, r.type, r.nullable])).toEqual(
        COLUMNS,
      );

      const identity = await client.query<{ is_identity: string; identity_generation: string }>(
        "select is_identity, identity_generation from information_schema.columns where table_name = 'drive_statistic' and column_name = 'id'",
      );
      expect(identity.rows).toEqual([{ is_identity: 'YES', identity_generation: 'ALWAYS' }]);

      const constraints = await client.query<{ name: string; definition: string }>(
        "select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where connamespace = 'public'::regnamespace and conrelid::regclass::text = any($1) and contype <> 'n' order by conname collate \"C\"",
        [[...TABLES]],
      );
      expect(Object.fromEntries(constraints.rows.map((r) => [r.name, r.definition]))).toEqual({
        // R1-23 (central 0017): only a draft row (a negative id) has no application number.
        candidate_summary_application_no_check:
          'CHECK (((application_no IS NOT NULL) OR (application_id < 0)))',
        candidate_summary_candidate_drive_key:
          'UNIQUE (candidate_id, drive_code) DEFERRABLE INITIALLY DEFERRED',
        // R1-84 and R1-86 (central 0039).
        candidate_summary_config_version_check: 'CHECK ((config_version >= 1))',
        candidate_summary_edit_count_check: 'CHECK (((edit_count >= 0) AND (edit_count <= 10)))',
        candidate_summary_deleted_check: 'CHECK (((NOT deleted) OR (candidate_id IS NULL)))',
        candidate_summary_drive_code_fkey:
          'FOREIGN KEY (drive_code) REFERENCES drive_database(drive_code)',
        candidate_summary_pkey: 'PRIMARY KEY (drive_code, application_id)',
        candidate_summary_version_check: 'CHECK ((version >= 1))',
        drive_statistic_application_count_check: 'CHECK ((application_count > 0))',
        drive_statistic_drive_code_fkey:
          'FOREIGN KEY (drive_code) REFERENCES drive_database(drive_code)',
        drive_statistic_pkey: 'PRIMARY KEY (id)',
        drive_statistic_run_application_count_check: 'CHECK ((application_count >= 0))',
        drive_statistic_run_drive_code_fkey:
          'FOREIGN KEY (drive_code) REFERENCES drive_database(drive_code)',
        drive_statistic_run_group_count_check: 'CHECK ((group_count >= 0))',
        drive_statistic_run_pkey: 'PRIMARY KEY (drive_code)',
      });

      const index = await client.query<{ unique: boolean; nulls: boolean; columns: string[] }>(
        "select x.indisunique as unique, x.indnullsnotdistinct as nulls, array(select a.attname::text from unnest(x.indkey::int2[]) with ordinality k(n, o) join pg_attribute a on a.attrelid = x.indrelid and a.attnum = k.n order by k.o) as columns from pg_index x where x.indexrelid = 'public.drive_statistic_group_key'::regclass",
      );
      expect(index.rows).toEqual([
        {
          unique: true,
          nulls: true,
          columns: ['drive_code', 'stage', 'state', 'category', 'gender', 'district', 'post'],
        },
      ]);

      const owners = await client.query<{ relname: string; owner: string }>(
        "select c.relname, pg_get_userbyid(c.relowner) as owner from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any($1) order by c.relname",
        [[...TABLES, 'drive_statistic_id_seq']],
      );
      expect(owners.rows).toEqual([
        { relname: 'candidate_summary', owner: 'prb_owner' },
        { relname: 'drive_statistic', owner: 'prb_owner' },
        { relname: 'drive_statistic_id_seq', owner: 'prb_owner' },
        { relname: 'drive_statistic_run', owner: 'prb_owner' },
      ]);
    });
  });

  it('TC-R1-04-01 an upsert on the primary key works with the deferred unique constraint', async () => {
    await world.drives('drive_a', 'drive_b');
    await withClient(async (client) => {
      await client.query('begin');
      await insertSummary(client, ['drive_a', '1', 'cand-1', 'A-1', '1']);
      await insertSummary(client, ['drive_a', '2', 'cand-2', 'A-2', '1']);
      await upsertSummary(client, ['drive_a', '2', 'cand-1', 'A-2']);
      await upsertSummary(client, ['drive_a', '1', 'cand-3', 'A-1']);
      await client.query('commit');

      const rows = await client.query(
        'select application_id::text as id, candidate_id from candidate_summary order by application_id',
      );
      expect(rows.rows).toEqual([
        { id: '1', candidate_id: 'cand-3' },
        { id: '2', candidate_id: 'cand-1' },
      ]);

      await client.query('begin');
      await client.query(
        "update candidate_summary set candidate_id = 'cand-3' where drive_code = 'drive_a' and application_id = 2",
      );
      expect(await sqlState(client.query('commit'))).toBe('23505');
    });
  });

  it('TC-R1-04-03 the central summary tables have the audit triggers', async () => {
    await world.drives('drive_a', 'drive_b');
    await withClient(async (client) => {
      const problems = await client.query(
        'select table_name, problem from audit_trigger_problems()',
      );
      expect(problems.rows).toEqual([]);
      const triggers = await client.query<{
        table: string;
        name: string;
        enabled: string;
        args: string;
      }>(
        'select c.relname as "table", t.tgname as name, t.tgenabled::text as enabled, encode(t.tgargs, \'hex\') as args from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = \'public\'::regnamespace and c.relname = any($1) and not t.tgisinternal order by c.relname collate "C", t.tgname collate "C"',
        [[...TABLES]],
      );
      const args = (hex: string): string[] =>
        Buffer.from(hex, 'hex')
          .toString('utf8')
          .split('\0')
          .filter((a) => a !== '');
      expect(triggers.rows.map((r) => [r.table, r.name, r.enabled, args(r.args)])).toEqual([
        ['candidate_summary', 'audit_delete_guard', 'O', []],
        ['candidate_summary', 'audit_row', 'O', ['drive_code', 'application_id']],
        ['candidate_summary', 'audit_truncate', 'O', []],
        ['drive_statistic', 'audit_delete_guard', 'O', []],
        ['drive_statistic', 'audit_row', 'O', ['id']],
        ['drive_statistic', 'audit_truncate', 'O', []],
        ['drive_statistic_run', 'audit_delete_guard', 'O', []],
        ['drive_statistic_run', 'audit_row', 'O', ['drive_code']],
        ['drive_statistic_run', 'audit_truncate', 'O', []],
      ]);
    });
  });

  it('TC-R1-04-06 the rights of prb_app on the central summary tables', async () => {
    await world.drives('drive_a', 'drive_b');
    const expectedApp: Record<string, string[]> = {
      candidate_summary: ['SELECT', 'INSERT', 'UPDATE'],
      drive_statistic: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
      drive_statistic_run: ['SELECT', 'INSERT', 'UPDATE'],
    };
    // R1-170: prb_read reads the summary only.
    const expectedRead: Record<string, string[]> = { candidate_summary: ['SELECT'] };
    await withClient(async (client) => {
      for (const table of TABLES) {
        for (const role of ['prb_app', 'prb_read']) {
          const granted: string[] = [];
          for (const privilege of PRIVILEGES) {
            const result = await client.query<{ ok: boolean }>(
              'select has_table_privilege($1, $2, $3) as ok',
              [role, table, privilege],
            );
            if (result.rows[0]?.ok === true) granted.push(privilege);
          }
          const wanted = (role === 'prb_app' ? expectedApp : expectedRead)[table] ?? [];
          expect(granted, `${role} ${table}`).toEqual(PRIVILEGES.filter((p) => wanted.includes(p)));
        }
      }
      for (const privilege of ['USAGE', 'SELECT', 'UPDATE']) {
        const result = await client.query<{ ok: boolean }>(
          "select has_sequence_privilege('prb_app', 'drive_statistic_id_seq', $1) as ok",
          [privilege],
        );
        expect(result.rows, privilege).toEqual([{ ok: false }]);
      }
      await insertSummary(client, ['drive_a', '1', 'cand-1', 'A-1', '1']);
      await client.query(
        "insert into drive_statistic (drive_code, stage, state, application_count) values ('drive_a', 'application', 'draft', 1)",
      );
      await client.query(
        "insert into drive_statistic_run (drive_code, calculated_at, application_count, group_count) values ('drive_a', now(), 1, 1)",
      );
    });

    const pool = new pg.Pool({ connectionString: world.appUrl, max: 1 });
    pool.on('error', () => undefined);
    const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
    try {
      // P3: an insert into drive_statistic works without a right on the sequence.
      await inTestActor(db, (trx) =>
        sql`insert into drive_statistic (drive_code, stage, state, application_count) values ('drive_b', 'application', 'draft', 1)`.execute(
          trx,
        ),
      );
      // R1-42: the superuser deletes with the test actor (trigger audit_delete_guard).
      await withClient(async (client) => {
        await withTestActor(client, () =>
          client.query("delete from drive_statistic where drive_code = 'drive_b'"),
        );
      });
      const statements: [string, (trx: Transaction<unknown>) => Promise<unknown>][] = [
        ['delete from candidate_summary', (trx) => sql`delete from candidate_summary`.execute(trx)],
        ['truncate candidate_summary', (trx) => sql`truncate candidate_summary`.execute(trx)],
        ['truncate drive_statistic', (trx) => sql`truncate drive_statistic`.execute(trx)],
        [
          'delete from drive_statistic_run',
          (trx) => sql`delete from drive_statistic_run`.execute(trx),
        ],
        [
          'alter table candidate_summary add column y int',
          (trx) => sql`alter table candidate_summary add column y int`.execute(trx),
        ],
      ];
      for (const [label, statement] of statements) {
        expect(await sqlState(inTestActor(db, statement)), label).toBe('42501');
      }
    } finally {
      await db.destroy();
    }
    await withClient(async (client) => {
      const counts = await client.query(
        'select (select count(*)::int from candidate_summary) as s, (select count(*)::int from drive_statistic) as d, (select count(*)::int from drive_statistic_run) as r',
      );
      expect(counts.rows).toEqual([{ s: 1, d: 1, r: 1 }]);
      const columns = await client.query(
        "select 1 from information_schema.columns where table_name = 'candidate_summary' and column_name = 'y'",
      );
      expect(columns.rows).toEqual([]);
    });
  });

  it('TC-R1-04-08 (e) to (h) the checks of the central tables', async () => {
    await world.drives('drive_a', 'drive_b');
    await withClient(async (client) => {
      const run = async (statement: () => Promise<unknown>): Promise<unknown> => {
        await client.query('begin');
        try {
          return await sqlState(statement());
        } finally {
          await client.query('rollback');
        }
      };
      const summary = (code: string, version: number): Promise<unknown> =>
        client.query(
          "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, version, changed_at) values ($1, 1, 'cand-1', 'A-1', $2, now())",
          [code, version],
        );
      expect(await run(() => summary('drive_a', 0))).toBe('23514'); // (e)
      expect(await run(() => summary('drive_zz', 1))).toBe('23503'); // (f)
      // Item plan L6: a deleted row has no candidate. The default of deleted is false.
      expect(
        await run(() =>
          client.query(
            "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, version, changed_at, deleted) values ('drive_a', 1, 'cand-1', 'A-1', 1, now(), true)",
          ),
        ),
      ).toBe('23514');
      await client.query('begin');
      try {
        await client.query(
          "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, version, changed_at, deleted) values ('drive_a', 1, null, 'A-1', 1, now(), true)",
        );
        await client.query(
          "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, version, changed_at) values ('drive_a', 2, 'cand-2', 'A-2', 1, now())",
        );
        const found = await client.query<{ id: string; deleted: boolean }>(
          'select application_id::text as id, deleted from candidate_summary order by application_id',
        );
        expect(found.rows).toEqual([
          { id: '1', deleted: true },
          { id: '2', deleted: false },
        ]);
      } finally {
        await client.query('rollback');
      }
      expect(
        await run(() =>
          client.query(
            "insert into drive_statistic (drive_code, stage, application_count) values ('drive_a', 'application', 0)",
          ),
        ),
      ).toBe('23514'); // (g)

      // (h)
      const statistic = (): Promise<unknown> =>
        client.query(
          'insert into drive_statistic (drive_code, stage, state, category, gender, district, post, application_count) values ($1, $2, $3, $4, $5, $6, $7, 1)',
          ['drive_a', ...G4],
        );
      await statistic();
      expect(await sqlState(statistic())).toBe('23505');

      const counts = await client.query(
        'select (select count(*)::int from candidate_summary) as s, (select count(*)::int from drive_statistic) as d, (select count(*)::int from drive_statistic_run) as r',
      );
      expect(counts.rows).toEqual([{ s: 0, d: 1, r: 0 }]);
    });
  });
});
