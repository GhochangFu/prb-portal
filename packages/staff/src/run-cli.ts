// The command line tool of the staff accounts (R1-07): create-super-admin (lead 4) and the
// break-glass command reset-super-admin-2fa (owner change 1; since the owner review of 2026-12-16
// it also clears the login limit in Redis). A password
// never comes from the command line, and an error line never holds an argument value. Every line
// goes through redact() before it reaches the output, so no URL and no URL password is shown
// (design 16; a staff copy of redact() of @prb/db).
import { parseArgs } from 'node:util';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { ConfigError } from '@prb/config';
import { loadMigrationConfig } from '@prb/db';
import { Redis } from 'ioredis';
import { StaffBootstrapError, bootstrapSuperAdmin } from './bootstrap.js';
import {
  loadArgon2Params,
  loadFirstPasswordTtlSeconds,
  loadStaffLoginUnlockConfig,
} from './config.js';
import { createStaffLoginUnlock } from './login-limit.js';
import { createStaffTrustRevoke } from './login-trust.js';
import { createStaffPasswordHasher } from './password-hasher.js';
import { maskStaffEmail, normalizeStaffEmail, normalizeStaffName } from './rules.js';
import { StaffConflictError } from './store.js';
import { StaffTotpResetError, resetSuperAdminTotp } from './totp-reset.js';

export interface StaffCliIo {
  out(line: string): void;
  err(line: string): void;
}

export interface StaffCliDeps {
  bootstrap?: typeof bootstrapSuperAdmin; // tests give a fake store
  resetTotp?: typeof resetSuperAdminTotp; // tests give a fake store
  now?: () => Date;
}

const CREATE = 'create-super-admin';
const REDIS_CONNECT_TIMEOUT_MS = 5000;
const RESET = 'reset-super-admin-2fa';
type Command = typeof CREATE | typeof RESET;
const USAGES: Record<Command, string> = {
  [CREATE]: `${CREATE} --email <email> --name <name>`,
  [RESET]: `${RESET} --email <email>`,
};
const OPTIONS: Record<Command, readonly string[]> = {
  [CREATE]: ['email', 'name'],
  [RESET]: ['email'],
};

function usageOf(command: Command | undefined): string {
  return command === undefined
    ? `usage: ${USAGES[CREATE]} | ${USAGES[RESET]}`
    : `usage: ${USAGES[command]}`;
}

// The first positional argument, when it is a command. The checks of the arguments are in parse().
function commandOf(argv: readonly string[]): Command | undefined {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  let first: string | undefined;
  try {
    first = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: false,
      options: { email: { type: 'string' }, name: { type: 'string' } },
    }).positionals[0];
  } catch {
    return undefined;
  }
  return first === CREATE || first === RESET ? first : undefined;
}

// A bad argument. The message is fixed text and never holds the value.
class UsageError extends Error {
  constructor(
    message: string,
    readonly command: Command | undefined,
  ) {
    super(message);
  }
}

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
  return result
    .replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***')
    .replace(/rediss?:\/\/\S+/g, 'redis://***');
}

// The first argument that starts with -- and is not an option of the command. Its name only, with
// no value (--password=x gives 'password').
function unknownOption(args: readonly string[], options: readonly string[]): string | undefined {
  for (const arg of args) {
    if (!arg.startsWith('--')) continue;
    const name = arg.slice(2).split('=')[0] ?? '';
    if (!options.includes(name)) return name;
  }
  return undefined;
}

function parse(
  argv: readonly string[],
  command: Command,
): { email: string; name: string | undefined } {
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const fail = (message: string): UsageError => new UsageError(message, command);
  const unknown = unknownOption(args, OPTIONS[command]);
  if (unknown !== undefined) throw fail(`unknown option --${unknown}`);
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
    throw fail('the arguments are not valid');
  }
  if (parsed.positionals.length !== 1 || parsed.positionals[0] !== command) {
    throw new UsageError('unknown command', undefined);
  }
  const { email, name } = parsed.values;
  if (email === undefined) throw fail('option --email is missing');
  let normalEmail: string;
  try {
    normalEmail = normalizeStaffEmail(email);
  } catch {
    throw fail('option --email is not valid');
  }
  if (command === RESET) return { email: normalEmail, name: undefined };
  if (name === undefined) throw fail('option --name is missing');
  let normalName: string;
  try {
    normalName = normalizeStaffName(name);
  } catch {
    throw fail('option --name is not valid');
  }
  return { email: normalEmail, name: normalName };
}

async function createSuperAdmin(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: StaffCliIo,
  deps: StaffCliDeps,
): Promise<number> {
  const { email, name = '' } = parse(argv, CREATE);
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

// 1 JSON line for each change on success, with the masked e-mail: staff_totp_reset_cli (the 2FA
// was removed), staff_login_trust_revoked_cli (all trusted devices ended, R1-70) and
// staff_login_unlock_cli (the login limit was cleared). A refusal is 1 JSON line with a fixed code
// on the error output (see runStaffCli), and the command changes nothing; at no_change (the 2FA is
// already gone) the trusted devices still end, with their line first (R1-70). All settings are read
// first: a missing REDIS_URL or STAFF_SESSION_HMAC_KEY changes nothing.
async function resetSuperAdmin2fa(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: StaffCliIo,
  deps: StaffCliDeps,
): Promise<number> {
  const { email } = parse(argv, RESET);
  const { migrationDatabaseUrl: url } = loadMigrationConfig(env);
  const limit = loadStaffLoginUnlockConfig(env);
  const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
  const redis = new Redis(limit.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    retryStrategy: () => null,
  });
  // A connection error comes back from the command; the event alone would stop the process.
  redis.on('error', () => undefined);
  try {
    const reset = deps.resetTotp ?? resetSuperAdminTotp;
    const clock = deps.now ?? (() => new Date());
    const login = createStaffLoginUnlock(
      redis,
      {
        hmacKey: limit.sessionHmacKey,
        windowSeconds: limit.windowSeconds,
        lockSeconds: limit.lockSeconds,
        accountLockSeconds: limit.accountLockSeconds,
      },
      clock,
    );
    const trust = createStaffTrustRevoke(redis, {
      hmacKey: limit.sessionHmacKey,
      trustSeconds: limit.trustSeconds,
    });
    const masked = maskStaffEmail(email);
    let result: Awaited<ReturnType<typeof resetSuperAdminTotp>>;
    try {
      result = await reset(db, { email, now: clock(), login, trust });
    } catch (error) {
      // At no_change the trusted devices still ended (the repair of R1-70): its line, then the error.
      if (error instanceof StaffTotpResetError && error.trustRevokedFor !== undefined) {
        io.out(
          JSON.stringify({
            event: 'staff_login_trust_revoked_cli',
            account: error.trustRevokedFor,
            email: masked,
          }),
        );
      }
      throw error;
    }
    if (result.totpReset) {
      io.out(JSON.stringify({ event: 'staff_totp_reset_cli', account: result.id, email: masked }));
    }
    if (result.trustRevoked) {
      io.out(
        JSON.stringify({
          event: 'staff_login_trust_revoked_cli',
          account: result.id,
          email: masked,
        }),
      );
    }
    if (result.loginUnlock) {
      io.out(
        JSON.stringify({ event: 'staff_login_unlock_cli', account: result.id, email: masked }),
      );
    }
    return 0;
  } finally {
    redis.disconnect();
    await db.destroy();
  }
}

export async function runStaffCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: StaffCliIo,
  deps: StaffCliDeps = {},
): Promise<number> {
  const secrets = [
    ...urlPassword(env.MIGRATION_DATABASE_URL),
    ...urlPassword(env.REDIS_URL),
    ...(env.STAFF_SESSION_HMAC_KEY === undefined || env.STAFF_SESSION_HMAC_KEY === ''
      ? []
      : [env.STAFF_SESSION_HMAC_KEY]),
  ];
  const safe: StaffCliIo = {
    out: (line) => {
      io.out(redact(line, secrets));
    },
    err: (line) => {
      io.err(redact(line, secrets));
    },
  };
  try {
    const command = commandOf(argv);
    if (command === RESET) return await resetSuperAdmin2fa(argv, env, safe, deps);
    if (command === CREATE) return await createSuperAdmin(argv, env, safe, deps);
    throw new UsageError('unknown command', undefined);
  } catch (error) {
    if (error instanceof UsageError) {
      safe.err(`${error.message}. ${usageOf(error.command)}`);
    } else if (error instanceof StaffTotpResetError) {
      safe.err(JSON.stringify({ error: error.code }));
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
