// The command line tool: bootstrap, migrate and create-drive. Every line goes through redact()
// before it reaches the output, so no password and no URL with a password is shown (design §16).
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ConfigError } from '@prb/config';
import { z } from 'zod';
import { loadMigrationConfig, parseSettings, postgresUrl } from './config.js';
import { createDriveDatabase } from './create-drive.js';
import { DbPlatformError } from './errors.js';
import { migrateAllDrives } from './migrate-drives.js';
import { migrateCentral } from './migrate-central.js';
import { bootstrapRoles } from './roles.js';

export interface CliIo {
  out(line: string): void;
  err(line: string): void;
}

const USAGE =
  'usage: bootstrap | migrate [--central-migrations <dir>] [--drive-migrations <dir>] | create-drive <code> [--host <host>] [--port <port>]';

const bootstrapSchema = z.object({
  BOOTSTRAP_DATABASE_URL: postgresUrl,
  PRB_MIGRATOR_PASSWORD: z.string().min(1),
  PRB_APP_PASSWORD: z.string().min(1),
  PRB_ADMIN_PASSWORD: z.string().min(1),
  PRB_OTP_DIR_PASSWORD: z.string().min(1),
  PRB_RECORDER_PASSWORD: z.string().min(1),
});

// A bad argument. The message is fixed text and never holds the value.
class UsageError extends Error {}

function urlPassword(value: string | undefined): string[] {
  if (value === undefined || !URL.canParse(value)) return [];
  const { password } = new URL(value);
  if (password === '') return [];
  try {
    return [password, decodeURIComponent(password)];
  } catch {
    // A bare % is not an escape: keep the raw password.
    return [password];
  }
}

function collectSecrets(env: NodeJS.ProcessEnv): string[] {
  return [
    ...urlPassword(env.MIGRATION_DATABASE_URL),
    ...urlPassword(env.BOOTSTRAP_DATABASE_URL),
    ...urlPassword(env.OTP_DIRECTORY_DATABASE_URL),
    ...urlPassword(env.RECORDER_DATABASE_URL),
    env.PRB_MIGRATOR_PASSWORD,
    env.PRB_APP_PASSWORD,
    env.PRB_ADMIN_PASSWORD,
    env.PRB_OTP_DIR_PASSWORD,
    env.PRB_RECORDER_PASSWORD,
  ].filter((secret): secret is string => secret !== undefined && secret !== '');
}

function redact(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) result = result.split(secret).join('***');
  return result.replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***');
}

async function assertDirectory(value: string | undefined, option: string): Promise<void> {
  if (value === undefined) return;
  const found = await stat(value).catch(() => undefined);
  if (found?.isDirectory() !== true) throw new UsageError(`${option} is not a directory`);
}

function pickOptions(values: Record<string, string | undefined>, allowed: readonly string[]): void {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !allowed.includes(name)) {
      throw new UsageError(`option --${name} does not belong to this command`);
    }
  }
}

async function runMigrate(
  values: { 'central-migrations'?: string; 'drive-migrations'?: string },
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  await assertDirectory(values['central-migrations'], '--central-migrations');
  await assertDirectory(values['drive-migrations'], '--drive-migrations');
  const { migrationDatabaseUrl: url } = loadMigrationConfig(env);

  const central = await migrateCentral({
    url,
    ...(values['central-migrations'] === undefined
      ? {}
      : { migrationsDir: values['central-migrations'] }),
  });
  io.out(`central: applied ${central.applied.length}`);
  for (const name of central.applied) io.out(`  ${name}`);

  const result = await migrateAllDrives({
    url,
    ...(values['drive-migrations'] === undefined
      ? {}
      : { migrationsDir: values['drive-migrations'] }),
  });
  for (const drive of result.drives) {
    io.out(`drive ${drive.code}: applied ${drive.applied.length}`);
    for (const name of drive.applied) io.out(`  ${name}`);
  }
  for (const code of result.skipped) io.out(`drive ${code}: skipped (not ready)`);
  if (result.status === 'ok') return 0;

  let line = `drive ${result.failedDrive}: failed`;
  if (result.migration !== undefined) line += ` at ${result.migration}`;
  line += ` (${result.reason}`;
  if (result.sqlState !== undefined) line += `, SQLSTATE ${result.sqlState}`;
  line += ')';
  if (result.detail !== undefined) line += `: ${result.detail}`;
  io.err(line);
  if (result.notStarted.length > 0) io.err(`not started: ${result.notStarted.join(', ')}`);
  return 1;
}

async function runCreateDrive(
  code: string | undefined,
  values: { host?: string; port?: string },
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  if (code === undefined) throw new UsageError('create-drive needs a drive code');
  if (values.host !== undefined && !/^[A-Za-z0-9._-]{1,253}$/.test(values.host)) {
    throw new UsageError('--host is not a valid host name');
  }
  if (
    values.port !== undefined &&
    (!/^[1-9][0-9]{0,4}$/.test(values.port) || Number(values.port) > 65535)
  ) {
    throw new UsageError('--port is not a valid port');
  }
  const { migrationDatabaseUrl: url } = loadMigrationConfig(env);
  const created = await createDriveDatabase(
    {
      code,
      ...(values.host === undefined ? {} : { host: values.host }),
      ...(values.port === undefined ? {} : { port: Number(values.port) }),
    },
    { url },
  );
  io.out(
    `drive ${created.code}: created (${created.databaseName}, schema ${created.schemaVersion})`,
  );
  return 0;
}

async function runBootstrap(env: NodeJS.ProcessEnv, io: CliIo): Promise<number> {
  const settings = parseSettings(bootstrapSchema, env);
  await bootstrapRoles(settings.BOOTSTRAP_DATABASE_URL, {
    PRB_MIGRATOR_PASSWORD: settings.PRB_MIGRATOR_PASSWORD,
    PRB_APP_PASSWORD: settings.PRB_APP_PASSWORD,
    PRB_ADMIN_PASSWORD: settings.PRB_ADMIN_PASSWORD,
    PRB_OTP_DIR_PASSWORD: settings.PRB_OTP_DIR_PASSWORD,
    PRB_RECORDER_PASSWORD: settings.PRB_RECORDER_PASSWORD,
  });
  io.out('roles: ready');
  return 0;
}

async function dispatch(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const parsed = parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options: {
      'central-migrations': { type: 'string' },
      'drive-migrations': { type: 'string' },
      host: { type: 'string' },
      port: { type: 'string' },
    },
  });
  const [command, ...rest] = parsed.positionals;
  const values: Record<string, string | undefined> = parsed.values;
  switch (command) {
    case 'bootstrap':
      pickOptions(values, []);
      if (rest.length > 0) throw new UsageError('bootstrap takes no argument');
      return runBootstrap(env, io);
    case 'migrate':
      pickOptions(values, ['central-migrations', 'drive-migrations']);
      if (rest.length > 0) throw new UsageError('migrate takes no argument');
      return runMigrate(parsed.values, env, io);
    case 'create-drive':
      pickOptions(values, ['host', 'port']);
      if (rest.length > 1) throw new UsageError('create-drive takes one drive code');
      return runCreateDrive(rest[0], parsed.values, env, io);
    default:
      throw new UsageError(command === undefined ? 'no command' : 'unknown command');
  }
}

export async function runCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  let secrets: readonly string[] = [];
  const safe: CliIo = {
    out: (line) => {
      io.out(redact(line, secrets));
    },
    err: (line) => {
      io.err(redact(line, secrets));
    },
  };
  try {
    secrets = collectSecrets(env);
    return await dispatch(argv, env, safe);
  } catch (error) {
    if (error instanceof ConfigError || error instanceof DbPlatformError) {
      safe.err(error.message);
    } else if (error instanceof UsageError) {
      safe.err(`${error.message}. ${USAGE}`);
    } else if (
      error instanceof TypeError &&
      'code' in error &&
      typeof error.code === 'string' &&
      error.code.startsWith('ERR_PARSE_ARGS_')
    ) {
      // parseArgs errors: the text names the option or the argument.
      safe.err(`${error.message}. ${USAGE}`);
    } else {
      safe.err(`unexpected error: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    return 1;
  }
}
