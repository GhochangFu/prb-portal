// Applies the drive migrations to each ready drive database, one drive at a time. The run stops
// at the first drive that fails. Each drive is one transaction, so a drive is complete or not
// changed, and a rerun continues where the run stopped.
import { isUnavailable, openDatabase, parseConnectionUrl } from './connection.js';
import { MigrationError, type MigrationErrorCode } from './errors.js';
import { driveHooks } from './flat-views.js';
import type { MigrationOptions } from './migrate-central.js';
import { DRIVE_MIGRATIONS_DIR, loadMigrationFiles } from './migration-files.js';
import { assertMigrationLogin, runMigrations, sqlStateOf } from './migration-runner.js';
import { listDrives, setSchemaVersion } from './registry.js';
import type { CentralDatabase } from './schema.js';

export type DriveFailureReason = MigrationErrorCode | 'drive_unavailable';

export interface MigratedDrive {
  code: string;
  applied: string[];
}

export type MigrateAllDrivesResult =
  | { status: 'ok'; drives: MigratedDrive[]; skipped: string[] }
  | {
      status: 'failed';
      drives: MigratedDrive[];
      failedDrive: string;
      reason: DriveFailureReason;
      migration?: string;
      sqlState?: string;
      detail?: string;
      migrated: string[];
      notStarted: string[];
      skipped: string[];
    };

export async function migrateAllDrives(options: MigrationOptions): Promise<MigrateAllDrivesResult> {
  // The folder first: a bad folder needs no connection.
  const files = await loadMigrationFiles(options.migrationsDir ?? DRIVE_MIGRATIONS_DIR);
  const version = files.at(-1)?.name;
  if (version === undefined) throw new MigrationError('migration_failed');

  const target = parseConnectionUrl(options.url);
  const central = openDatabase<CentralDatabase>(target, 1);
  try {
    // A refused login stops here, before any connection to a drive database.
    await assertMigrationLogin(central);
    const rows = await listDrives(central);
    const ready = rows.filter((row) => row.state === 'ready');
    const skipped = rows.filter((row) => row.state !== 'ready').map((row) => row.driveCode);

    const drives: MigratedDrive[] = [];
    for (const [index, row] of ready.entries()) {
      const driveDb = openDatabase<unknown>(
        { ...target, host: row.host, port: row.port, database: row.databaseName },
        1,
      );
      let applied: string[];
      try {
        await assertMigrationLogin(driveDb);
        ({ applied } = await runMigrations(driveDb, files, driveHooks()));
      } catch (error) {
        // Any other error of this drive (for example a dropped database, 3D000) is a failure of
        // this drive too. Only its SQLSTATE is kept: its message can hold a statement.
        const reason: DriveFailureReason =
          error instanceof MigrationError
            ? error.code
            : isUnavailable(error)
              ? 'drive_unavailable'
              : 'migration_failed';
        const fields = error instanceof MigrationError ? error : undefined;
        const sqlState =
          fields === undefined
            ? reason === 'migration_failed'
              ? sqlStateOf(error)
              : undefined
            : fields.sqlState;
        return {
          status: 'failed',
          drives,
          failedDrive: row.driveCode,
          reason,
          ...(fields?.migration === undefined ? {} : { migration: fields.migration }),
          ...(sqlState === undefined ? {} : { sqlState }),
          ...(fields?.detail === undefined ? {} : { detail: fields.detail }),
          migrated: drives.map((d) => d.code),
          notStarted: ready.slice(index + 1).map((r) => r.driveCode),
          skipped,
        };
      } finally {
        await driveDb.destroy();
      }
      // Outside the drive try: an error of the central database is thrown, never reported as a
      // failure of this drive. The drive is complete, and a rerun writes the version again.
      // Also when nothing was applied: this repairs a version that a stopped run did not write.
      await setSchemaVersion(central, row.driveCode, version);
      drives.push({ code: row.driveCode, applied });
    }
    return { status: 'ok', drives, skipped };
  } finally {
    await central.destroy();
  }
}
