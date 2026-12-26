// The audit acceptance test of direct SQL on each data table (R1-36, design 14.2). The tables come
// from the catalogue of PostgreSQL, so a new table is in the test with no change here.
import { driveDb, startAuditWorld, withAdmin, type AuditWorld } from '@prb/test-world';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditReader, type AuditReader } from './audit-acceptance-world.js';

const CENTRAL = 'prb_central';
const DATABASES = [CENTRAL, driveDb('drive_a')];
const AUDIT_TABLES = ['audit_event', 'audit_change'];
// notification_log is a log of its own (R1-05, owner decision O5): only a TRUNCATE shows.
// R1-137 adds UPDATE and DELETE (owner answer Q5 of R1-36).
const LOG_TABLES = ['notification_log'];
const ALL = ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'];

let world: AuditWorld;
let reader: AuditReader;
let login: string;

beforeAll(async () => {
  world = await startAuditWorld();
  await world.stateA();
  reader = auditReader(world);
  const { username, password } = new URL(world.adminUrl);
  login = username;
  for (const database of DATABASES) {
    const superuser = { user: username, password: decodeURIComponent(password) };
    const made = await world.psql(superuser, database, CREATE_CHANGE_TABLE);
    expect(made.exitCode, made.output).toBe(0);
  }
});

afterAll(async () => {
  await world.stop();
});

async function dataTables(database: string): Promise<string[]> {
  const result = await withAdmin(world, database, (client) =>
    client.query<{ name: string }>(
      "select c.relname::text as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1",
    ),
  );
  return result.rows.map((row) => row.name).filter((name) => !AUDIT_TABLES.includes(name));
}

// INSERT, UPDATE, DELETE and TRUNCATE on 1 table of any form. The changes are
// committed, so this file has a PostgreSQL server of its own. First it takes the own rules of the table away (checks, foreign keys, NOT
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

describe('direct SQL on each data table in the audit log', () => {
  it.each(DATABASES)(
    'TC-R1-36-13 each change of each data table of %s shows',
    async (database) => {
      const tables = await dataTables(database);
      expect(tables.length).toBeGreaterThan(5);
      const gaps: string[] = [];
      await reader.fresh();
      for (const table of tables) {
        await withAdmin(world, database, (client) =>
          client.query('select public.change_table($1)', [table]),
        );
        const { changes } = await reader.fresh();
        const shown = changes.filter((row) => row.tableName === table && row.database === database);
        const operations = new Set(shown.map((row) => row.operation));
        for (const operation of ALL) {
          if (!operations.has(operation)) gaps.push(`${table}: ${operation}`);
        }
        for (const row of shown) {
          expect(row.dbUser, table).toBe(login);
          if (row.operation === 'DELETE' || row.operation === 'TRUNCATE') {
            expect(row.actorId, table).toBe('dba-0001');
          }
        }
      }
      const known = database === CENTRAL ? LOG_TABLES : [];
      expect(gaps).toEqual(
        known.flatMap((table) => ['INSERT', 'UPDATE', 'DELETE'].map((one) => `${table}: ${one}`)),
      );
    },
    180_000,
  );
});
