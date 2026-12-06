// Reads a migration folder: one `<NNNN>_<name>.sql` file per migration, in byte order of the name.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MigrationError } from './errors.js';
import { MIGRATION_NAME_PATTERN } from './names.js';

export interface MigrationFile {
  readonly name: string; // the file name without .sql
  readonly checksum: string; // SHA-256 of the file bytes, 64 lower-case hexadecimal characters
  readonly sql: string;
}

// The same relative path works from src/ and from dist/.
export const CENTRAL_MIGRATIONS_DIR = fileURLToPath(
  new URL('../migrations/central/', import.meta.url),
);
export const DRIVE_MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/drive/', import.meta.url));

export async function loadMigrationFiles(dir: string): Promise<MigrationFile[]> {
  const entries = await readdir(dir);
  const files: MigrationFile[] = [];
  for (const entry of entries) {
    const name = entry.endsWith('.sql') ? entry.slice(0, -'.sql'.length) : '';
    if (!MIGRATION_NAME_PATTERN.test(name)) {
      // A wrong name must not be skipped without a message.
      throw new MigrationError('migration_failed', { migration: entry });
    }
    const bytes = await readFile(join(dir, entry));
    files.push({
      name,
      checksum: createHash('sha256').update(bytes).digest('hex'),
      sql: bytes.toString('utf8'),
    });
  }
  // Byte order, not locale order (localeCompare would differ between machines).
  return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
