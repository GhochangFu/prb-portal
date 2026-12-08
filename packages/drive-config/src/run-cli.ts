// The command line tool `drive-config`. Every line goes through redact() before it reaches the
// output, and an error line is a fixed text or a code: no stack, no SQL text, no URL (design §16).
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CHECK_ERROR_EXIT, runCheck } from './check-command.js';
import type { CliIo } from './check-command.js';
import { DEFAULT_DRIVES_ROOT } from './files.js';
import { collectSecrets, redact } from './redact.js';

export type { CliIo } from './check-command.js';

const USAGE = 'usage: drive-config check <file> [--root <dir>]';

function isParseArgsError(error: unknown): error is TypeError & { code: string } {
  return (
    error instanceof TypeError &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.startsWith('ERR_PARSE_ARGS_')
  );
}

/** The folder against which a path that is not absolute is resolved (pnpm sets INIT_CWD). */
function baseFolder(env: NodeJS.ProcessEnv): string {
  const initCwd = env.INIT_CWD;
  return initCwd !== undefined && initCwd !== '' ? initCwd : process.cwd();
}

async function dispatch(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      strict: true,
      options: { root: { type: 'string' } },
    });
  } catch (error) {
    if (!isParseArgsError(error)) {
      throw error;
    }
    // The message of parseArgs names the option: it is not shown.
    if (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
      io.err('unknown option');
    }
    io.err(USAGE);
    return CHECK_ERROR_EXIT;
  }
  const [command, ...rest] = parsed.positionals;
  const [file] = rest;
  if (command === 'check' && rest.length === 1 && file !== undefined) {
    const base = baseFolder(env);
    return runCheck(
      resolve(base, file),
      resolve(base, parsed.values.root ?? DEFAULT_DRIVES_ROOT),
      io,
    );
  }
  io.err(USAGE);
  return CHECK_ERROR_EXIT;
}

/** Runs the command `drive-config` and gives the exit code. Never throws. */
export async function runDriveConfigCli(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  const secrets = collectSecrets(env);
  const safe: CliIo = {
    out: (line) => {
      io.out(redact(line, secrets));
    },
    err: (line) => {
      io.err(redact(line, secrets));
    },
  };
  try {
    return await dispatch(argv, env, safe);
  } catch {
    safe.err('unexpected error');
    return CHECK_ERROR_EXIT;
  }
}
