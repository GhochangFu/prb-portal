// The flat view v_application: the typed columns of application, and one column for each key of
// extra_fields. The runner makes it after the files (hook `after`), so a file never needs to know
// the keys.
import { sql, type Kysely, type Transaction } from 'kysely';
import { openDatabase, parseConnectionUrl } from './connection.js';
import { DriveNotFoundError, DriveNotReadyError, FlatViewError } from './errors.js';
import { driveDatabaseName, VIEW_COLUMN_PATTERN } from './names.js';
import { assertMigrationLogin, inSchemaChange, type RunHooks } from './migration-runner.js';
import { findDrive } from './registry.js';
import type { CentralDatabase } from './schema.js';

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

async function tableColumnNames(trx: Transaction<unknown>): Promise<string[]> {
  const result = await sql<ColumnRow>`
    select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'application'
     order by ordinal_position`.execute(trx);
  return result.rows.map((row) => row.column_name);
}

// The keys of the view: its columns that the table does not have, in column order.
export async function readFlatViewKeys(trx: Transaction<unknown>): Promise<string[]> {
  const result = await sql<ColumnRow>`
    select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'v_application'
     order by ordinal_position`.execute(trx);
  const own = new Set(await tableColumnNames(trx));
  return result.rows.map((row) => row.column_name).filter((name) => !own.has(name));
}

// One closure for each run: the view depends on the table, so it is dropped before the files and
// made again after them, with the keys that it had (less a key that is now a table column).
export function driveHooks(): RunHooks {
  let keys: string[] = [];
  return {
    before: async (trx) => {
      keys = await readFlatViewKeys(trx);
      await sql`drop view if exists v_application`.execute(trx);
    },
    after: async (trx) => {
      const own = new Set(await tableColumnNames(trx));
      await rebuildFlatView(
        trx,
        keys.filter((key) => !own.has(key)),
      );
    },
  };
}

// A drive database for a schema change: the login of `url` must be a migration login, and the
// drive must be ready. Task 8 uses it too.
export async function openDriveForSchemaChange(
  code: string,
  url: string,
): Promise<{ drive: Kysely<unknown>; close(): Promise<void> }> {
  driveDatabaseName(code); // refuses a bad code before any connection
  const target = parseConnectionUrl(url);
  const central = openDatabase<CentralDatabase>(target, 1);
  let drive: Kysely<unknown> | undefined;
  try {
    await assertMigrationLogin(central);
    const row = await findDrive(central, code);
    if (row === undefined) throw new DriveNotFoundError(code);
    if (row.state !== 'ready') throw new DriveNotReadyError(code);
    drive = openDatabase<unknown>(
      { ...target, host: row.host, port: row.port, database: row.databaseName },
      1,
    );
    const opened = drive;
    return {
      drive: opened,
      close: async () => {
        await opened.destroy();
        await central.destroy();
      },
    };
  } catch (error) {
    await drive?.destroy();
    await central.destroy();
    throw error;
  }
}

// Makes the view again with the keys of the list. A key that the table has as a stored generated
// column is left out (the table column has the value); any other table column is a conflict.
export async function refreshFlatViews(
  code: string,
  keys: readonly string[],
  options: { url: string },
): Promise<void> {
  // The check comes before any connection.
  for (const key of keys) {
    if (!VIEW_COLUMN_PATTERN.test(key)) throw new FlatViewError('invalid_view_column');
  }
  if (new Set(keys).size !== keys.length) throw new FlatViewError('invalid_view_column');

  const opened = await openDriveForSchemaChange(code, options.url);
  try {
    await inSchemaChange(opened.drive, async (trx) => {
      const table = await sql<{
        column_name: string;
        is_generated: string;
      }>`
        select column_name, is_generated from information_schema.columns
         where table_schema = 'public' and table_name = 'application'`.execute(trx);
      const generated = new Map(table.rows.map((row) => [row.column_name, row.is_generated]));
      const wanted: string[] = [];
      for (const key of keys) {
        const kind = generated.get(key);
        if (kind === undefined) wanted.push(key);
        else if (kind !== 'ALWAYS') throw new FlatViewError('view_column_conflict');
      }
      await rebuildFlatView(trx, wanted);
    });
  } finally {
    await opened.close();
  }
}
