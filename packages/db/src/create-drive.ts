// Makes one drive database: the registry row, the database, the grants and the standard schema.
import { sql, type Kysely } from 'kysely';
import { isUnavailable, openDatabase, parseConnectionUrl } from './connection.js';
import {
  DriveCreationError,
  DriveExistsError,
  DriveUnavailableError,
  MigrationError,
} from './errors.js';
import { driveHooks } from './flat-views.js';
import type { MigrationOptions } from './migrate-central.js';
import { DRIVE_MIGRATIONS_DIR, loadMigrationFiles } from './migration-files.js';
import { assertMigrationLogin, runMigrations } from './migration-runner.js';
import { driveDatabaseName } from './names.js';
import { claimDrive, releaseClaim, setDriveState } from './registry.js';
import type { CentralDatabase } from './schema.js';

export interface NewDrive {
  code: string;
  // The server of the drive database. The default is the server of options.url.
  host?: string;
  port?: number;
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

async function hasHistory(db: Kysely<unknown>): Promise<boolean> {
  const result = await sql<{
    found: number;
  }>`select 1 as found from pg_tables where schemaname = 'public' and tablename = 'schema_migration'`.execute(
    db,
  );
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
  let serverDb: Kysely<unknown> | undefined;
  let driveDb: Kysely<unknown> | undefined;
  try {
    await assertMigrationLogin(central);
    const claim = await claimDrive(central, {
      driveCode: drive.code,
      host: drive.host ?? target.host,
      port: drive.port ?? target.port,
      databaseName,
    });
    if (claim === undefined) throw new DriveExistsError(drive.code);
    // A retry keeps the server of the row: the database of the earlier try is there. A caller
    // that names another server is refused before any connection to a drive server, and the row
    // goes back to 'failed'.
    if (
      claim.kind === 'retry' &&
      ((drive.host !== undefined && drive.host !== claim.host) ||
        (drive.port !== undefined && drive.port !== claim.port))
    ) {
      await setDriveState(central, drive.code, 'failed');
      throw new DriveExistsError(drive.code);
    }
    // The server of the drive. The user, the password and the TLS settings are the ones of the URL.
    const server =
      claim.kind === 'retry'
        ? { ...target, host: claim.host, port: claim.port }
        : { ...target, host: drive.host ?? target.host, port: drive.port ?? target.port };

    // Whether the database was there before this call. Undefined until the server answers.
    let existed: boolean | undefined;
    try {
      // Each drive server has its own prb_central: the database is made on that server.
      serverDb = openDatabase<unknown>({ ...server, database: 'prb_central' }, 1);
      existed = await databaseExists(serverDb, databaseName);
      if (!existed) {
        await sql`create database ${sql.id(databaseName)} owner prb_owner encoding 'UTF8' template template0`.execute(
          serverDb,
        );
      }

      driveDb = openDatabase<unknown>({ ...server, database: databaseName }, 1);
      // A new drive must find an empty database. A retry (on the server of the row) may also find
      // the schema of an earlier try that committed before its 'ready' write failed:
      // runMigrations checks that history and applies only the pending files. The check comes
      // before the grants: a refused call does not change a database that was there before.
      if ((await hasTable(driveDb)) && !(claim.kind === 'retry' && (await hasHistory(driveDb)))) {
        throw new DriveExistsError(drive.code);
      }
      await sql`revoke all on database ${sql.id(databaseName)} from public`.execute(serverDb);
      await sql`grant connect on database ${sql.id(databaseName)} to prb_app`.execute(serverDb);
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
    } catch (error) {
      if (claim.kind === 'new' && existed !== false) {
        // A new claim on a database that this call did not make (it was there before, or the
        // server did not answer): any error undoes the claim, and the state is never 'failed'.
        // Thus no later call takes over that database as a retry. If the undo fails, the row
        // stays 'creating', which no call takes over either.
        await releaseClaim(central, drive.code).catch(() => undefined);
      } else {
        // A failed write of the state must not hide the cause.
        await setDriveState(central, drive.code, 'failed').catch(() => undefined);
      }
      if (isUnavailable(error)) throw new DriveUnavailableError(drive.code);
      throw error;
    }
    // Outside the drive try: an error of the central database is thrown as it is, never reported
    // as an unavailable drive. The drive schema committed, and a retry completes it.
    try {
      await setDriveState(central, drive.code, 'ready', schemaVersion);
    } catch (error) {
      await setDriveState(central, drive.code, 'failed').catch(() => undefined);
      throw error;
    }
    return { code: drive.code, databaseName, state: 'ready', schemaVersion };
  } finally {
    await driveDb?.destroy();
    await serverDb?.destroy();
    await central.destroy();
  }
}
