// The command line tool of the profile: `masters load --file <path> --reason <text>`. The output
// is 1 JSON line: on stdout for a load, on stderr for a failure. No other output: no URL, no
// password and no database message goes out.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { loadMigrationConfig, type CliIo } from '@prb/db';
import { MasterLoadError, loadMasters, type MasterLoadResult } from './masters/loader.js';

export type { CliIo };

async function mastersLoad(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): Promise<MasterLoadResult> {
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const parsed = parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options: { file: { type: 'string' }, reason: { type: 'string' } },
  });
  const [group, command, ...rest] = parsed.positionals;
  // A bad command or argument: no usage code exists, so the general failure.
  if (group !== 'masters' || command !== 'load' || rest.length > 0) {
    throw new MasterLoadError('master_load_failed', null);
  }
  const { file, reason } = parsed.values;
  if (reason === undefined || reason.trim() === '') {
    throw new MasterLoadError('reason_required', null);
  }
  if (file === undefined) throw new MasterLoadError('master_file_invalid', null);
  const fileText = await readFile(file, 'utf8').catch(() => {
    throw new MasterLoadError('master_file_invalid', null);
  });
  // The same setting and login as `cli migrate` of @prb/db (prb_migrator on prb_central).
  const { migrationDatabaseUrl } = loadMigrationConfig(env);
  const db = openDatabase<unknown>(parseConnectionUrl(migrationDatabaseUrl), 1);
  try {
    return await loadMasters(db, { fileText, reason });
  } finally {
    await db.destroy();
  }
}

export async function runProfileCli(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  io: CliIo,
): Promise<number> {
  try {
    const result = await mastersLoad(argv, env);
    io.out(
      JSON.stringify({
        event: 'masters_loaded',
        inserted: result.inserted,
        updated: result.updated,
        unchanged: result.unchanged,
      }),
    );
    return 0;
  } catch (error) {
    const failure =
      error instanceof MasterLoadError ? error : new MasterLoadError('master_load_failed', null);
    io.err(JSON.stringify({ event: 'masters_load_failed', error: failure.code, row: failure.row }));
    return 1;
  }
}
