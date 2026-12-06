// Applies the central migrations with the migration login (prb_migrator).
import { openDatabase, parseConnectionUrl } from './connection.js';
import { CENTRAL_MIGRATIONS_DIR, loadMigrationFiles } from './migration-files.js';
import { assertMigrationLogin, runMigrations } from './migration-runner.js';

export interface MigrationOptions {
  url: string;
  migrationsDir?: string;
}

export async function migrateCentral(options: MigrationOptions): Promise<{ applied: string[] }> {
  // The folder first: a bad folder needs no connection.
  const files = await loadMigrationFiles(options.migrationsDir ?? CENTRAL_MIGRATIONS_DIR);
  const db = openDatabase<unknown>(parseConnectionUrl(options.url), 1);
  try {
    await assertMigrationLogin(db);
    return await runMigrations(db, files);
  } finally {
    await db.destroy();
  }
}
