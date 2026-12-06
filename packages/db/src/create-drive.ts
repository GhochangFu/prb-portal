// Makes one drive database: the registry row, the database, the grants and the standard schema.
import { sql, type Kysely } from 'kysely';
import { openDatabase, parseConnectionUrl } from './connection.js';
import { DriveCreationError, DriveExistsError, MigrationError } from './errors.js';
import { driveHooks } from './flat-views.js';
import type { MigrationOptions } from './migrate-central.js';
import { DRIVE_MIGRATIONS_DIR, loadMigrationFiles } from './migration-files.js';
import { assertMigrationLogin, runMigrations } from './migration-runner.js';
import { driveDatabaseName } from './names.js';
import { claimDrive, setDriveState } from './registry.js';
import type { CentralDatabase } from './schema.js';

export interface NewDrive {
  code: string;
}

export interface CreatedDrive {
  code: string;
  databaseName: string;
  state: 'ready';
  schemaVersion: string;
}

async function databaseExists<T>(db: Kysely<T>, name: string): Promise<boolean> {
  const result = await sql<{
    found: number;
  }>`select 1 as found from pg_database where datname = ${name}`.execute(db);
  return result.rows.length > 0;
}

async function hasTable(db: Kysely<unknown>): Promise<boolean> {
  const result = await sql<{
    found: number;
  }>`select 1 as found from pg_tables where schemaname = 'public'`.execute(db);
  return result.rows.length > 0;
}

export async function createDriveDatabase(
  drive: NewDrive,
  options: MigrationOptions,
): Promise<CreatedDrive> {
  // The name check and the folder come first: a bad input needs no connection.
  const databaseName = driveDatabaseName(drive.code);
  const files = await loadMigrationFiles(options.migrationsDir ?? DRIVE_MIGRATIONS_DIR);
  const schemaVersion = files.at(-1)?.name;
  if (schemaVersion === undefined) throw new MigrationError('migration_failed');

  const target = parseConnectionUrl(options.url);
  const central = openDatabase<CentralDatabase>(target, 1);
  let driveDb: Kysely<unknown> | undefined;
  try {
    await assertMigrationLogin(central);
    const claimed = await claimDrive(central, {
      driveCode: drive.code,
      host: target.host,
      port: target.port,
      databaseName,
    });
    if (!claimed) throw new DriveExistsError(drive.code);

    try {
      if (!(await databaseExists(central, databaseName))) {
        await sql`create database ${sql.id(databaseName)} owner prb_owner encoding 'UTF8' template template0`.execute(
          central,
        );
      }
      await sql`revoke all on database ${sql.id(databaseName)} from public`.execute(central);
      await sql`grant connect on database ${sql.id(databaseName)} to prb_app`.execute(central);

      driveDb = openDatabase<unknown>({ ...target, database: databaseName }, 1);
      // A retry after a failure must find an empty database.
      if (await hasTable(driveDb)) throw new DriveExistsError(drive.code);
      try {
        await runMigrations(driveDb, files, driveHooks());
      } catch (error) {
        if (error instanceof MigrationError) {
          throw new DriveCreationError(drive.code, {
            ...(error.migration === undefined ? {} : { migration: error.migration }),
            ...(error.sqlState === undefined ? {} : { sqlState: error.sqlState }),
          });
        }
        throw error;
      }
      await setDriveState(central, drive.code, 'ready', schemaVersion);
    } catch (error) {
      await setDriveState(central, drive.code, 'failed');
      throw error;
    }
    return { code: drive.code, databaseName, state: 'ready', schemaVersion };
  } finally {
    await driveDb?.destroy();
    await central.destroy();
  }
}
