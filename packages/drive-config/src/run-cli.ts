// The command line tool `drive-config`. Every line goes through redact() before it reaches the
// output, and an error line is a fixed text or a code: no stack, no SQL text, no URL (design §16).
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CHECK_ERROR_EXIT, runCheck } from './check-command.js';
import type { CliIo } from './check-command.js';
import { DEFAULT_DRIVES_ROOT } from './files.js';
import { OPEN_POINTS_ERROR_EXIT, OPEN_POINTS_USAGE, runOpenPoints } from './open-points-command.js';
import { RECORD_ERROR_EXIT, RECORD_USAGE, recordOptions, runRecord } from './record-command.js';
import { collectSecrets, redact } from './redact.js';

export type { CliIo } from './check-command.js';

const CHECK_USAGE = 'usage: drive-config check <file> [--root <dir>]';

/** The options that take a value in the next argument (when not written as `--option=value`). */
const VALUE_OPTIONS = new Set(['--root', '--actor', '--reason']);

/** The command of the arguments: the first argument that is not an option or an option value. */
function commandOf(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (VALUE_OPTIONS.has(arg)) {
      index += 1;
    } else if (!arg.startsWith('-')) {
      return arg;
    }
  }
  return undefined;
}

/** The usage line and the exit code of a usage error of the command. */
function usageOf(command: string | undefined): { line: string; exit: number } {
  if (command === 'record') {
    return { line: RECORD_USAGE, exit: RECORD_ERROR_EXIT };
  }
  if (command === 'open-points') {
    return { line: OPEN_POINTS_USAGE, exit: OPEN_POINTS_ERROR_EXIT };
  }
  return { line: CHECK_USAGE, exit: CHECK_ERROR_EXIT };
}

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
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  const usage = usageOf(commandOf(args));
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        root: { type: 'string' },
        actor: { type: 'string' },
        reason: { type: 'string' },
      },
    });
  } catch (error) {
    if (!isParseArgsError(error)) {
      throw error;
    }
    // The message of parseArgs names the option: it is not shown.
    if (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
      io.err('unknown option');
    }
    io.err(usage.line);
    return usage.exit;
  }
  const [command, ...rest] = parsed.positionals;
  const [file] = rest;
  const { root, actor, reason } = parsed.values;
  const base = baseFolder(env);
  if (
    command === 'open-points' &&
    rest.length === 0 &&
    actor === undefined &&
    reason === undefined
  ) {
    return runOpenPoints(resolve(base, root ?? DEFAULT_DRIVES_ROOT), io);
  }
  if (rest.length !== 1 || file === undefined) {
    io.err(usage.line);
    return usage.exit;
  }
  const paths = { file: resolve(base, file), root: resolve(base, root ?? DEFAULT_DRIVES_ROOT) };
  if (command === 'check' && actor === undefined && reason === undefined) {
    return runCheck(paths.file, paths.root, io);
  }
  if (command === 'record') {
    // The options are checked before any read and any connection.
    const options = recordOptions(actor, reason);
    if (options !== null) {
      return runRecord({ ...paths, ...options }, env, io);
    }
  }
  io.err(usage.line);
  return usage.exit;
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
  // pnpm can pass a first-level `--`.
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  try {
    return await dispatch(args, env, safe);
  } catch {
    safe.err('unexpected error');
    return usageOf(commandOf(args)).exit;
  }
}
