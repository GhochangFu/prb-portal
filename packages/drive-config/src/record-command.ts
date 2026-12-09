// `drive-config record <file> --actor <staff id> --reason <text> [--root <dir>]`: the drive
// creation and the version record (design §8.4 points 4 and 5). Exit code 0 or 1. Each output
// line is a fixed text, a code or a value of the files (design §16).
import { ConfigError } from '@prb/config';
import { loadMigrationConfig } from '@prb/db';
import type { RunnerReport } from '@prb/drives';
import type { RuleError } from '@prb/rules';
import type { CliIo } from './check-command.js';
import { readDriveFiles } from './files.js';
import { prepareRecord, recordPrepared } from './record.js';
import type { RecordResult } from './record.js';

export const RECORD_USAGE =
  'usage: drive-config record <file> --actor <staff id> --reason <text> [--root <dir>]';

/** The exit code of each refused run, usage error and unexpected error. */
export const RECORD_ERROR_EXIT = 1;

const ACTOR = /^[A-Za-z0-9._-]{1,64}$/;
const CONTROL = /\p{Cc}/u;
const REASON_MAX = 1000;
/** The longest JSON text of a mismatch line. */
const JSON_MAX = 64;

export interface RecordArgs {
  /** The configuration file and the drives root, resolved. */
  file: string;
  root: string;
  actor: string;
  reason: string;
}

/**
 * The checked options of `record`, or `null` for a usage error. The reason is trimmed: 1 to 1,000
 * code points and no control character.
 */
export function recordOptions(
  actor: string | undefined,
  reason: string | undefined,
): { actor: string; reason: string } | null {
  if (actor === undefined || reason === undefined || !ACTOR.test(actor)) {
    return null;
  }
  const trimmed = reason.trim();
  const length = Array.from(trimmed).length;
  if (length < 1 || length > REASON_MAX || CONTROL.test(trimmed)) {
    return null;
  }
  return { actor, reason: trimmed };
}

function errorLine(error: RuleError): string {
  return error.path === '' ? error.code : `${error.path}: ${error.code}`;
}

function cut(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length > JSON_MAX ? text.slice(0, JSON_MAX) : text;
}

/** The lines of test candidates that did not pass. */
function candidateLines(report: RunnerReport): string[] {
  if (report.status !== 'failed') {
    // A candidate file with a fault: the lines of its errors.
    return report.errors.map(errorLine);
  }
  return [
    `test_candidates_failed (failed: ${String(report.failed)}, gaps: ${String(report.gaps.length)})`,
    ...report.mismatches.map(
      (mismatch) =>
        `${mismatch.candidateId} ${mismatch.path}: expected ${cut(mismatch.expected)}, actual ${cut(mismatch.actual)}`,
    ),
    ...report.gaps.map((gap) => {
      const reasons = [gap.ageResult, gap.fee].filter((reason) => reason !== undefined);
      return `gap ${JSON.stringify(gap.values)}: ${reasons.join(', ')}`;
    }),
  ];
}

/** The stderr lines of a refused run. */
function failureLines(result: Extract<RecordResult, { ok: false }>): string[] {
  const drive = `drive ${result.driveCode ?? ''}`;
  const version = `${drive} version ${String(result.version ?? '')}`;
  switch (result.code) {
    case 'invalid_config':
      return (result.errors ?? []).map(errorLine);
    case 'test_candidates_failed':
      return result.report === undefined ? [result.code] : candidateLines(result.report);
    case 'version_conflict':
      return [`${version}: version_conflict`];
    case 'version_gap':
      return [`${version}: version_gap (expected ${String(result.expected ?? '')})`];
    case 'record_failed':
      return [`${version}: record_failed (SQLSTATE ${result.detail ?? ''})`];
    case 'drive_not_found':
    case 'drive_not_ready':
      return [`${drive}: ${result.code}`];
    case 'drive_exists':
    case 'drive_creation_failed':
      return [result.detail ?? result.code];
    case 'database_unavailable':
      return [result.detail === undefined ? result.code : `${result.code} (${result.detail})`];
    case 'test_candidates_missing':
    case 'not_migration_login':
    case 'busy':
      return [result.code];
  }
}

/** Writes the lines of a refused run and gives its exit code. */
function refused(result: Extract<RecordResult, { ok: false }>, io: CliIo): number {
  for (const line of failureLines(result)) {
    io.err(line);
  }
  return RECORD_ERROR_EXIT;
}

/** Runs `record` with checked options and gives the exit code. */
export async function runRecord(
  args: RecordArgs,
  env: NodeJS.ProcessEnv,
  io: CliIo,
): Promise<number> {
  const read = await readDriveFiles(args.file, args.root);
  if (!read.ok) {
    io.err(read.code === 'file_not_found' ? 'file not found' : 'invalid_file_name');
    return RECORD_ERROR_EXIT;
  }
  // Steps 1 and 2 (the loader and the test candidates) come before the settings (step 3).
  const prepared = prepareRecord(read.files);
  if (!prepared.ok) {
    return refused(prepared, io);
  }
  let url: string;
  try {
    url = loadMigrationConfig(env).migrationDatabaseUrl;
  } catch (error) {
    if (error instanceof ConfigError) {
      io.err(error.message);
      return RECORD_ERROR_EXIT;
    }
    throw error;
  }
  const result = await recordPrepared(prepared.record, {
    actor: args.actor,
    reason: args.reason,
    url,
  });
  if (result.created && result.driveCode !== null) {
    io.out(`drive ${result.driveCode}: created (prb_drive_${result.driveCode})`);
  }
  if (!result.ok) {
    return refused(result, io);
  }
  io.out(
    `drive ${result.driveCode} version ${String(result.version)}: ${result.recorded ? 'recorded' : 'already recorded'}`,
  );
  return 0;
}
