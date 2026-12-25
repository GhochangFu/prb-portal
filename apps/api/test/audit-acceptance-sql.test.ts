// The audit acceptance test of direct SQL (R1-36, design 14.2): a change that a person makes with
// SQL, not with the portal, shows in the audit log with the login of that person. The tables come
// from the catalogue of PostgreSQL, so a new table is in the test with no change here.
import {
  APP,
  MIGRATOR,
  SQL_WRITER_1,
  driveDb,
  sqlState,
  startAuditWorld,
  withAdmin,
  withLogin,
  type AuditWorld,
  type Login,
} from '@prb/test-world';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditReader, type AuditReader } from './audit-acceptance-world.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const DATABASES = [CENTRAL, DRIVE];
const AUDIT_TABLES = ['audit_event', 'audit_change'];
// notification_log is a log of its own (R1-05, owner decision O5): only a TRUNCATE shows. See the
// owner question Q5 of the report of R1-36.
const LOG_TABLES = ['notification_log'];
const ALL = ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'];

let world: AuditWorld;
let reader: AuditReader;

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  reader = auditReader(world);
  for (const database of DATABASES) {
    const made = await world.psql(superuser(), database, CREATE_CHANGE_TABLE);
    expect(made.exitCode, made.output).toBe(0);
  }
});

afterAll(async () => {
  await world.stop();
});

function superuser(): Login {
  const url = new URL(world.adminUrl);
  return { user: url.username, password: decodeURIComponent(url.password) };
}

async function dataTables(client: pg.Client): Promise<string[]> {
  const result = await client.query<{ name: string }>(
    "select c.relname::text as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1",
  );
  return result.rows.map((row) => row.name).filter((name) => !AUDIT_TABLES.includes(name));
}

// INSERT, UPDATE, DELETE and TRUNCATE on 1 table of any form. The function runs in a transaction
// that is rolled back. First it takes the own rules of the table away (checks, foreign keys, NOT
// NULL, identity, triggers), but not the audit triggers: then a row with only its key is good.
const CREATE_CHANGE_TABLE = `
create function public.change_table(p_table text) returns void language plpgsql as $$
declare
  v_table regclass := format('public.%I', p_table)::regclass;
  v_rule text;
  v_columns text;
  v_first text;
  v_values text;
  v_where text;
  v_count bigint;
begin
  for v_rule in
    select format('drop constraint %I cascade', conname) from pg_constraint
     where conrelid = v_table and contype in ('c', 'f', 'u', 'x')
    union all
    select format('disable trigger %I', tgname) from pg_trigger
     where tgrelid = v_table and not tgisinternal and tgname not like 'audit\\_%'
    union all
    select format('alter column %I drop identity', attname) from pg_attribute
     where attrelid = v_table and attnum > 0 and attidentity <> ''
    union all
    select format('alter column %I drop not null', attname) from pg_attribute
     where attrelid = v_table and attnum > 0 and not attisdropped and attnotnull
       and attnum <> all (select unnest(conkey) from pg_constraint
                           where conrelid = v_table and contype = 'p')
  loop
    execute format('alter table %s %s', v_table, v_rule);
  end loop;

  select string_agg(format('%I', k.name), ', '), min(format('%I', k.name)),
      string_agg(format('%L', k.value), ', '), string_agg(format('%I = %L', k.name, k.value), ' and ')
    into v_columns, v_first, v_values, v_where
    from (select a.attname as name,
            case format_type(a.atttypid, null)
              when 'uuid' then '00000000-0000-4000-8000-000000000036'
              when 'date' then '2026-12-01'
              when 'timestamp with time zone' then '2026-12-01T00:00:00Z'
              else '36' end as value
            from pg_constraint p join pg_attribute a on a.attrelid = p.conrelid
              and a.attnum = any (p.conkey)
           where p.conrelid = v_table and p.contype = 'p' order by a.attnum) as k;

  execute format('insert into %s (%s) values (%s)', v_table, v_columns, v_values);
  execute format('update %s set %s = %s where %s', v_table, v_first, v_first, v_where);
  get diagnostics v_count = row_count;
  if v_count <> 1 then raise exception 'no update of %', p_table; end if;
  perform set_config('prb.actor_id', 'dba-0001', true),
    set_config('prb.actor_role', 'super_admin', true),
    set_config('prb.reason', 'Order PRB/2026/36', true);
  execute format('delete from %s where %s', v_table, v_where);
  get diagnostics v_count = row_count;
  if v_count <> 1 then raise exception 'no delete of %', p_table; end if;
  execute format('truncate %s cascade', v_table);
end $$;
`;

interface Shown {
  operation: string;
  db_user: string;
  actor_id: string | null;
}

// The changes that the 4 statements on 1 table wrote.
async function changesOf(client: pg.Client, table: string): Promise<Shown[]> {
  await client.query('begin');
  try {
    const known = await client.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from public.audit_change',
    );
    await client.query('select public.change_table($1)', [table]);
    const shown = await client.query<Shown>(
      'select operation, db_user::text as db_user, actor_id from public.audit_change where id > $1 and table_name = $2 order by id',
      [known.rows[0]?.id, table],
    );
    return shown.rows;
  } finally {
    await client.query('rollback');
  }
}

type Run = (client: pg.Client) => Promise<unknown>;
const DELETES: Run[] = [
  (client) => client.query('delete from application'),
  (client) => client.query('truncate application cascade'),
];
const AUDIT_CHANGES: Run[] = [
  (client) => client.query("update public.audit_event set request_id = 'x'"),
  (client) => client.query('delete from public.audit_event'),
  (client) => client.query('truncate public.audit_event'),
  (client) => client.query("update public.audit_change set request_id = 'x'"),
  (client) => client.query('delete from public.audit_change'),
  (client) => client.query('truncate public.audit_change'),
];

describe('direct SQL in the audit log', () => {
  it.each(DATABASES)(
    'TC-R1-36-13 each change of each data table of %s shows',
    async (database) => {
      const missing = await withAdmin(world, database, async (client) => {
        const login = (await client.query<{ name: string }>('select session_user::text as name'))
          .rows[0]?.name;
        const tables = await dataTables(client);
        expect(tables.length).toBeGreaterThan(5);
        const gaps: string[] = [];
        for (const table of tables) {
          const shown = await changesOf(client, table);
          const operations = new Set(shown.map((row) => row.operation));
          for (const operation of ALL) {
            if (!operations.has(operation)) gaps.push(`${table}: ${operation}`);
          }
          for (const row of shown) {
            expect(row.db_user, table).toBe(login);
            if (row.operation === 'DELETE' || row.operation === 'TRUNCATE') {
              expect(row.actor_id, table).toBe('dba-0001');
            }
          }
        }
        return gaps;
      });
      const known = database === CENTRAL ? LOG_TABLES : [];
      expect(missing).toEqual(
        known.flatMap((table) => ['INSERT', 'UPDATE', 'DELETE'].map((one) => `${table}: ${one}`)),
      );
    },
    120_000,
  );

  it('TC-R1-36-14 a change with psql shows in the view with the login of the person', async () => {
    await withAdmin(world, DRIVE, (client) =>
      client.query("insert into application (application_no, name) values ('A-0036', 'Test Name')"),
    );
    await world.sqlWriter1();
    await reader.fresh();
    const update =
      "update application set payment_state = 'paid' where application_no = 'A-0036';\n";
    const result = await world.psql(SQL_WRITER_1, DRIVE, update);
    expect(result.exitCode, result.output).toBe(0);
    const root = superuser();
    const byRoot = await world.psql(
      root,
      DRIVE,
      "update application set name = 'Other Name' where application_no = 'A-0036';\n",
    );
    expect(byRoot.exitCode, byRoot.output).toBe(0);

    const { events, changes } = await reader.fresh();
    expect(events).toEqual([]); // SQL has no action of the portal
    const shown = changes.filter((change) => change.tableName === 'application');
    expect(shown.map((change) => [change.operation, change.dbUser, change.database])).toEqual([
      ['UPDATE', SQL_WRITER_1.user, DRIVE],
      ['UPDATE', root.user, DRIVE],
    ]);
    expect(shown[0]?.oldRowText).not.toContain('"paid"');
    expect(shown[0]?.newRowText).toContain('"paid"');
    expect(shown[1]?.oldRowText).toContain('Test Name');
    expect(shown[1]?.newRowText).toContain('Other Name');
  });

  it('TC-R1-36-15 (a) a DELETE and a TRUNCATE with no actor are refused', async () => {
    await withAdmin(world, DRIVE, (client) =>
      client.query("insert into application (application_no, name) values ('A-0037', 'Test Name')"),
    );
    for (const run of DELETES) {
      const bySql = (client: pg.Client): Promise<unknown> => sqlState(run(client));
      expect(await withAdmin(world, DRIVE, bySql)).toBe('42501');
      expect(await withLogin(world, MIGRATOR, DRIVE, bySql)).toBe('42501');
    }
    const left = await withAdmin(world, DRIVE, (client) =>
      client.query("select from application where application_no = 'A-0037'"),
    );
    expect(left.rowCount).toBe(1);
  });

  it.each(DATABASES)(
    'TC-R1-36-15 (b) no login can change or delete a row of the audit log of %s',
    async (database) => {
      const count = (): Promise<unknown> =>
        withAdmin(world, database, async (client) => {
          const result = await client.query<{ events: string; changes: string }>(
            'select (select count(*) from public.audit_event) as events, (select count(*) from public.audit_change) as changes',
          );
          return result.rows;
        });
      const before = await count();
      for (const run of AUDIT_CHANGES) {
        const bySql = (client: pg.Client): Promise<unknown> => sqlState(run(client));
        for (const state of [
          await withAdmin(world, database, bySql),
          await withLogin(world, MIGRATOR, database, bySql),
          await withLogin(world, APP, database, bySql),
        ]) {
          expect(state).toBe('42501');
        }
      }
      expect(await count()).toEqual(before);
    },
  );

  it('TC-R1-36-16 a read with SQL does not show: pgaudit is not there before R1-33', async () => {
    await reader.fresh();
    await withAdmin(world, DRIVE, (client) => client.query('select name from application'));
    expect(await reader.fresh()).toEqual({ events: [], changes: [] });
    // When R1-33 adds pgaudit, this test fails on purpose: then prove the reads here.
    const settings = await withAdmin(world, CENTRAL, (client) =>
      client.query<{ libraries: string; extensions: string }>(
        "select current_setting('shared_preload_libraries') as libraries, (select count(*)::text from pg_extension where extname = 'pgaudit') as extensions",
      ),
    );
    expect(settings.rows[0]?.libraries).not.toContain('pgaudit');
    expect(settings.rows[0]?.extensions).toBe('0');
  });
});
