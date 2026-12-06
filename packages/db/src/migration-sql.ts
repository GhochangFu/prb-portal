// The only place that runs SQL text that is not a string literal (design §16). The text is a
// migration file of this repository, never input from a user. The runner checked its SHA-256.
import { sql, type Transaction } from 'kysely';
import type { MigrationFile } from './migration-files.js';

export async function executeMigrationSql(
  trx: Transaction<unknown>,
  file: MigrationFile,
): Promise<void> {
  await sql.raw(file.sql).execute(trx);
}
