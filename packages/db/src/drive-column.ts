// addDriveColumn: one typed column for one drive database (design §6.3). The column goes into the
// table `application`, into the record `drive_column` and into the flat view, in one transaction.
import { sql } from 'kysely';
import { DriveColumnError } from './errors.js';
import { driveHooks, openDriveForSchemaChange } from './flat-views.js';
import { inSchemaChange } from './migration-runner.js';
import { DRIVE_COLUMN_PATTERN } from './names.js';

// The only types a drive column can have. The text of the caller is a key here and never goes
// into SQL.
const COLUMN_TYPES = {
  integer: sql`integer`,
  numeric: sql`numeric`,
  text: sql`text`,
  date: sql`date`,
  boolean: sql`boolean`,
} as const;

export type DriveColumnType = keyof typeof COLUMN_TYPES;

function isColumnType(type: string): type is DriveColumnType {
  return Object.hasOwn(COLUMN_TYPES, type);
}

export async function addDriveColumn(
  code: string,
  name: string,
  type: string,
  options: { url: string },
): Promise<void> {
  // The checks come before any connection.
  if (!DRIVE_COLUMN_PATTERN.test(name) || !isColumnType(type)) {
    throw new DriveColumnError('invalid_drive_column');
  }
  const opened = await openDriveForSchemaChange(code, options.url);
  try {
    await inSchemaChange(opened.drive, async (trx) => {
      const found = await sql<{ found: number }>`
        select 1 as found from information_schema.columns
         where table_schema = 'public' and table_name = 'application' and column_name = ${name}`.execute(
        trx,
      );
      if (found.rows.length > 0) throw new DriveColumnError('drive_column_exists');
      // The view depends on the table: the hooks keep its keys, drop it and make it again (a key
      // that is now a table column is left out).
      const hooks = driveHooks();
      await hooks.before(trx);
      await sql`alter table application add column ${sql.id(name)} ${COLUMN_TYPES[type]}`.execute(
        trx,
      );
      // A key of extra_fields with the same name keeps its value in the new column (the key stays).
      // A value that cannot be cast stops the transaction, and nothing changes. The DateStyle is
      // fixed, so the role or server default does not change how a date is read.
      await sql`set local datestyle = 'ISO, YMD'`.execute(trx);
      await sql`update application set ${sql.id(name)} = (extra_fields ->> ${name}::text)::${COLUMN_TYPES[type]}
                 where extra_fields ? ${name}::text`.execute(trx);
      await sql`insert into drive_column (column_name, data_type) values (${name}, ${type})`.execute(
        trx,
      );
      await hooks.after(trx);
    });
  } finally {
    await opened.close();
  }
}
