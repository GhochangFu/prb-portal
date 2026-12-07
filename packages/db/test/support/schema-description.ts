// One sorted JSON text of schema public, to compare 2 databases (TC-R1-02-17, -23).
import type pg from 'pg';

type Row = Record<string, unknown>;

export async function describeSchema(client: pg.Client): Promise<string> {
  const tables = await client.query<Row>(
    'select tablename as name from pg_tables where schemaname = \'public\' order by tablename collate "C"',
  );
  const columns = await client.query<Row>(
    'select c.relname as "table", a.attname as name, format_type(a.atttypid, a.atttypmod) as type, not a.attnotnull as nullable, pg_get_expr(d.adbin, d.adrelid) as "default", a.attgenerated::text as generated, a.attidentity::text as identity from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where n.nspname = \'public\' and c.relkind = \'r\' and a.attnum > 0 and not a.attisdropped order by c.relname collate "C", a.attname collate "C"',
  );
  const constraints = await client.query<Row>(
    'select c.relname as "table", k.conname, pg_get_constraintdef(k.oid) as definition from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = \'public\' order by c.relname collate "C", k.conname collate "C"',
  );
  const indexes = await client.query<Row>(
    'select c.relname as "table", i.relname as name, pg_get_indexdef(i.oid) as definition from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class c on c.oid = x.indrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = \'public\' order by c.relname collate "C", i.relname collate "C"',
  );
  const views = await client.query<Row>(
    "select c.relname as name, pg_get_viewdef(c.oid) as definition from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v' order by c.relname collate \"C\"",
  );
  const privileges = await client.query<Row>(
    "select c.relname as name, c.relkind::text as kind, (select coalesce(array_agg(a::text order by a::text collate \"C\"), '{}') from unnest(c.relacl) a) as acl from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v', 'S') order by c.relname collate \"C\"",
  );
  const triggers = await client.query<Row>(
    'select c.relname as "table", t.tgname as name, t.tgenabled::text as enabled, pg_get_triggerdef(t.oid) as definition from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = \'public\' and not t.tgisinternal order by c.relname collate "C", t.tgname collate "C"',
  );
  const functions = await client.query<Row>(
    'select p.proname as name, pg_get_function_identity_arguments(p.oid) as arguments, pg_get_userbyid(p.proowner) as owner, p.prosecdef, p.proconfig, (select coalesce(array_agg(a::text order by a::text collate "C"), \'{}\') from unnest(p.proacl) a) as acl from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = \'public\' order by p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C"',
  );
  const defaultAcl = await client.query<Row>(
    'select pg_get_userbyid(d.defaclrole) as role, d.defaclnamespace::regnamespace::text as schema, d.defaclobjtype::text as kind, (select coalesce(array_agg(a::text order by a::text collate "C"), \'{}\') from unnest(d.defaclacl) a) as acl from pg_default_acl d order by pg_get_userbyid(d.defaclrole) collate "C", d.defaclnamespace::regnamespace::text collate "C", d.defaclobjtype::text collate "C"',
  );
  const columnPrivileges = await client.query<Row>(
    'select c.relname, a.attname, (select array_agg(x::text order by x::text collate "C") from unnest(a.attacl) x) as attacl from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = \'public\' and a.attacl is not null and not a.attisdropped order by c.relname collate "C", a.attname collate "C"',
  );
  const present = await client.query<{ present: boolean }>(
    "select to_regclass('public.schema_migration') is not null as present",
  );
  const migrations =
    present.rows[0]?.present === true
      ? await client.query<Row>(
          'select name, checksum from schema_migration order by name collate "C"',
        )
      : undefined;
  return JSON.stringify(
    {
      tables: tables.rows,
      columns: columns.rows,
      constraints: constraints.rows,
      indexes: indexes.rows,
      views: views.rows,
      privileges: privileges.rows,
      columnPrivileges: columnPrivileges.rows,
      triggers: triggers.rows,
      functions: functions.rows,
      defaultAcl: defaultAcl.rows,
      migrations: migrations?.rows ?? [],
    },
    null,
    1,
  );
}
