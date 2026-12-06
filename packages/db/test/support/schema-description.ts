// One sorted JSON text of schema public, to compare 2 databases (TC-R1-02-17, -23).
import type pg from 'pg';

async function rows(client: pg.Client, text: string): Promise<Record<string, unknown>[]> {
  const result = await client.query<Record<string, unknown>>(text);
  return result.rows;
}

export async function describeSchema(client: pg.Client): Promise<string> {
  const tables = await rows(
    client,
    'select tablename as name from pg_tables where schemaname = \'public\' order by 1 collate "C"',
  );
  const columns = await rows(
    client,
    `select c.relname as "table", a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
            not a.attnotnull as nullable, pg_get_expr(d.adbin, d.adrelid) as "default",
            a.attgenerated::text as generated, a.attidentity::text as identity
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       join pg_namespace n on n.oid = c.relnamespace
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
      order by 1 collate "C", 2 collate "C"`,
  );
  const constraints = await rows(
    client,
    `select c.relname as "table", k.conname, pg_get_constraintdef(k.oid) as definition
       from pg_constraint k
       join pg_class c on c.oid = k.conrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
      order by 1 collate "C", 2 collate "C"`,
  );
  const indexes = await rows(
    client,
    `select c.relname as "table", i.relname as name, pg_get_indexdef(i.oid) as definition
       from pg_index x
       join pg_class i on i.oid = x.indexrelid
       join pg_class c on c.oid = x.indrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
      order by 1 collate "C", 2 collate "C"`,
  );
  const views = await rows(
    client,
    `select c.relname as name, pg_get_viewdef(c.oid) as definition
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'
      order by 1 collate "C"`,
  );
  const history = (await rows(
    client,
    "select to_regclass('public.schema_migration') is not null as present",
  )) as { present: boolean }[];
  const migrations =
    history[0]?.present === true
      ? await rows(client, 'select name, checksum from schema_migration order by name collate "C"')
      : [];
  return JSON.stringify({ tables, columns, constraints, indexes, views, migrations }, null, 1);
}
