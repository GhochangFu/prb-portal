// The flat view v_application: the typed columns of application, and one column for each key of
// extra_fields. The runner makes it after the files (hook `after`), so a file never needs to know
// the keys.
import { sql, type Transaction } from 'kysely';
import { FlatViewError } from './errors.js';
import { VIEW_COLUMN_PATTERN } from './names.js';
import type { RunHooks } from './migration-runner.js';

interface ColumnRow {
  column_name: string;
}

export async function rebuildFlatView(
  trx: Transaction<unknown>,
  keys: readonly string[],
): Promise<void> {
  // The check comes before any statement: sql.lit puts the text into the statement.
  for (const key of keys) {
    if (!VIEW_COLUMN_PATTERN.test(key)) throw new FlatViewError('invalid_view_column');
  }
  await sql`drop view if exists v_application`.execute(trx);
  const columns = await sql<ColumnRow>`
    select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'application'
     order by ordinal_position`.execute(trx);
  const parts = [
    ...columns.rows
      .filter((row) => row.column_name !== 'extra_fields')
      .map((row) => sql.id(row.column_name)),
    ...keys.map((key) => sql`(extra_fields ->> ${sql.lit(key)}) as ${sql.id(key)}`),
  ];
  await sql`create view v_application as select ${sql.join(parts)} from application`.execute(trx);
  // The default privileges gave data changes: the view is read only.
  await sql`revoke all on v_application from prb_app`.execute(trx);
  await sql`grant select on v_application to prb_app, prb_read`.execute(trx);
}

export function driveHooks(): RunHooks {
  return { after: (trx) => rebuildFlatView(trx, []) };
}
