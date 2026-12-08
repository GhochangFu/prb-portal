// The command line tool of the staff accounts: create-super-admin (R1-07, lead 4). A password
// never comes from the command line, and an error line never holds an argument value. Every line
// goes through redact() before it reaches the output, so no URL and no URL password is shown
// (design 16; a staff copy of redact() of @prb/db).
import { parseArgs } from 'node:util';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { loadMigrationConfig } from '@prb/db';
import { StaffBootstrapError, bootstrapSuperAdmin } from './bootstrap.js';
import { loadArgon2Params, loadFirstPasswordTtlSeconds } from './config.js';
import { createStaffPasswordHasher } from './password-hasher.js';
import { normalizeStaffEmail, normalizeStaffName } from './rules.js';
import { StaffConflictError } from './store.js';

export interface StaffCliIo {
  out(line: string): void;
  err(line: string): void;
}

export interface StaffCliDeps {
  bootstrap?: typeof bootstrapSuperAdmin; // tests give a fake store
  now?: () => Date;
}

const COMMAND = 'create-super-admin';
const USAGE = `usage: ${COMMAND} --email <email> --name <name>`;
const OPTIONS = ['email', 'name'];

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

function redact(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) result = result.split(secret).join('***');
  return result.replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***');
}

// The first argument that starts with -- and is not --email or --name. Its name only, with no
// value (--password=x gives 'password').
function unknownOption(args: readonly string[]): string | undefined {
  for (const arg of args) {
    if (!arg.startsWith('--')) continue;
    const name = arg.slice(2).split('=')[0] ?? '';
    if (!OPTIONS.includes(name)) return name;
  }
  return undefined;
}

function parse(argv: readonly string[]): { email: string; name: string } {
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const unknown = unknownOption(args);
  if (unknown !== undefined) throw new UsageError(`unknown option --${unknown}`);
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: { email: { type: 'string' }, name: { type: 'string' } },
    });
  } catch {
    // The text of a parseArgs error can hold a value.
    throw new UsageError('the arguments are not valid');
  }
  if (parsed.positionals.length !== 1 || parsed.positionals[0] !== COMMAND) {
    throw new UsageError('unknown command');
  }
  const { email, name } = parsed.values;
  if (email === undefined) throw new UsageError('option --email is missing');
  let normalEmail: string;
  try {
    normalEmail = normalizeStaffEmail(email);
  } catch {
    throw new UsageError('option --email is not valid');
  }
  if (name === undefined) throw new UsageError('option --name is missing');
  let normalName: string;
  try {
    normalName = normalizeStaffName(name);
  } catch {
    throw new UsageError('option --name is not valid');
  }
  return { email: normalEmail, name: normalName };
}

async function createSuperAdmin(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: StaffCliIo,
  deps: StaffCliDeps,
): Promise<number> {
  const { email, name } = parse(argv);
  const { migrationDatabaseUrl: url } = loadMigrationConfig(env);
  const ttlSeconds = loadFirstPasswordTtlSeconds(env);
  const hasher = await createStaffPasswordHasher(loadArgon2Params(env));
  const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
  try {
    const bootstrap = deps.bootstrap ?? bootstrapSuperAdmin;
    const now = (deps.now ?? (() => new Date()))();
    // The first password is a one-time password: it ends after STAFF_FIRST_PASSWORD_TTL_SECONDS.
    const firstPasswordExpiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const created = await bootstrap(db, { email, name, hasher, firstPasswordExpiresAt, now });
    io.out(`super admin ${email}: created`);
    io.out(`first password: ${created.firstPassword}`);
    io.out(`the first password expires at ${firstPasswordExpiresAt.toISOString()}`);
    return 0;
  } finally {
    await db.destroy();
  }
}

export async function runStaffCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: StaffCliIo,
  deps: StaffCliDeps = {},
): Promise<number> {
  const secrets = urlPassword(env.MIGRATION_DATABASE_URL);
  const safe: StaffCliIo = {
    out: (line) => {
      io.out(redact(line, secrets));
    },
    err: (line) => {
      io.err(redact(line, secrets));
    },
  };
  try {
    return await createSuperAdmin(argv, env, safe, deps);
  } catch (error) {
    if (error instanceof UsageError) {
      safe.err(`${error.message}. ${USAGE}`);
    } else if (error instanceof ConfigError) {
      safe.err(error.message);
    } else if (error instanceof StaffBootstrapError) {
      safe.err('a super admin exists');
    } else if (error instanceof StaffConflictError) {
      safe.err('the e-mail address is in use');
    } else {
      safe.err(`unexpected error: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    return 1;
  }
}
