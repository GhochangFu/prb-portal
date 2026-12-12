// The job `print-copy` (R1-15, design 12.1): the print copy of a checked photo or signature. The
// job reads the object of the row, checks its SHA-256, makes the copy and puts it under a new key.
// It is safe to run again: a row with a copy changes nothing. A log line and an audit row have
// no key, no checksum and no message of an error (L10).
import { createHash } from 'node:crypto';
import {
  errorFields,
  openAuditDatabases,
  withAudit,
  type AuditContext,
  type AuditLogger,
} from '@prb/audit';
import type { Kysely } from 'kysely';
import { newPrintKey } from '../keys.js';
import { FileStorageError, type FileStore } from '../store.js';
import { makePrintCopy } from './print-copy.js';
import { readPrintRow, setPrintCopy, setPrintState, type PrintRow } from './rows.js';

export interface PrintJobDeps {
  centralDatabaseUrl: string;
  store: FileStore;
  logger: AuditLogger;
}

export type PrintJobErrorCode =
  | 'bad_job_data'
  | 'drive_not_ready'
  | 'file_missing'
  | 'checksum_mismatch'
  | 'unreadable'
  | 'print_too_large'
  | 'storage_unavailable'
  // Each other error (for example of the database): a fixed code, never its message.
  | 'internal_error';

/** The error of a print job. The message is the code: it never holds a value. */
export class PrintJobError extends Error {
  readonly code: PrintJobErrorCode;

  constructor(code: PrintJobErrorCode) {
    super(code);
    this.name = 'PrintJobError';
    this.code = code;
  }
}

/**
 * The errors that a retry cannot fix (the bytes at the key, or no object): the row is marked
 * `failed` at the first attempt and the worker stops the job (BullMQ UnrecoverableError).
 */
export const PERMANENT_PRINT_ERRORS = [
  'unreadable',
  'checksum_mismatch',
  'print_too_large',
  'file_missing',
] as const satisfies readonly PrintJobErrorCode[];

/** True for a PrintJobError whose code is in PERMANENT_PRINT_ERRORS. */
export function isPermanentPrintError(error: unknown): error is PrintJobError {
  return (
    error instanceof PrintJobError &&
    (PERMANENT_PRINT_ERRORS as readonly PrintJobErrorCode[]).includes(error.code)
  );
}

export type PrintJobResult = 'made' | 'exists' | 'skipped';

const DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;
const FILE_ID = /^[0-9]{1,19}$/;
const ACTOR = 'file-print';

/** Exactly { driveCode, fileId }: a drive code and a text of 1 to 19 digits. */
export function parsePrintJobData(data: unknown): { driveCode: string; fileId: string } {
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const keys = Object.keys(data).sort();
    const { driveCode, fileId } = data as Record<string, unknown>;
    if (
      keys.length === 2 &&
      keys[0] === 'driveCode' &&
      keys[1] === 'fileId' &&
      typeof driveCode === 'string' &&
      DRIVE_CODE.test(driveCode) &&
      typeof fileId === 'string' &&
      FILE_ID.test(fileId)
    ) {
      return { driveCode, fileId };
    }
  }
  throw new PrintJobError('bad_job_data');
}

interface Target {
  driveCode: string;
  fileId: string;
  jobId: string;
}

// The log fields that every line of a job has. No key, no checksum.
function fieldsOf(target: Target, row: PrintRow): Record<string, string> {
  return {
    driveCode: target.driveCode,
    slot: row.slot,
    fileId: target.fileId,
    jobId: target.jobId,
  };
}

function auditContext(
  target: Target,
  row: PrintRow,
  action: string,
  newValue: unknown,
): AuditContext {
  return {
    actorId: ACTOR,
    actorRole: 'system',
    ip: null,
    device: null,
    requestId: target.jobId,
    action,
    objectType: 'application_file',
    objectId: row.candidateId,
    newValue,
  };
}

// A change that no row took (the row changed meanwhile) rolls back, with its audit row.
class NoRowChanged extends Error {
  constructor() {
    super('no_row_changed');
    this.name = 'NoRowChanged';
  }
}

async function audited(
  db: Kysely<unknown>,
  context: AuditContext,
  change: (trx: Parameters<typeof setPrintState>[0]) => Promise<number>,
): Promise<boolean> {
  try {
    await withAudit(db, context, async (trx) => {
      if ((await change(trx)) === 0) throw new NoRowChanged();
    });
    return true;
  } catch (error) {
    if (error instanceof NoRowChanged) return false;
    throw error;
  }
}

async function skip(
  db: Kysely<unknown>,
  deps: PrintJobDeps,
  target: Target,
  row: PrintRow,
  reason: string,
): Promise<PrintJobResult> {
  await audited(
    db,
    auditContext(target, row, 'application.file_print_copy_skipped', { reason }),
    (trx) => setPrintState(trx, target.fileId, 'skipped'),
  );
  deps.logger.info(
    { event: 'print_copy_skipped', ...fieldsOf(target, row), reason },
    'print copy skipped',
  );
  return 'skipped';
}

// The error of a step as a PrintJobError. A store error is `storage_unavailable`.
function jobError(error: unknown): unknown {
  return error instanceof FileStorageError ? new PrintJobError('storage_unavailable') : error;
}

// The steps after the row checks. Returns when the copy is made.
async function makeCopy(
  db: Kysely<unknown>,
  deps: PrintJobDeps,
  target: Target,
  row: PrintRow,
): Promise<PrintJobResult> {
  const source = await deps.store.read(row.objectKey, row.sizeBytes);
  if (source === undefined) throw new PrintJobError('file_missing');
  if (createHash('sha256').update(source).digest('base64') !== row.sha256) {
    throw new PrintJobError('checksum_mismatch');
  }
  const copy = makePrintCopy(source, row.slot === 'photo' ? 'photo' : 'signature');
  if (!copy.ok) throw new PrintJobError(copy.code);
  const key = newPrintKey(target.driveCode);
  await deps.store.put(key, copy.bytes, 'image/jpeg');
  const done = await audited(
    db,
    auditContext(target, row, 'application.file_print_copy_made', {
      slot: row.slot,
      sizeBytes: copy.bytes.length,
      quality: copy.quality,
    }),
    (trx) =>
      setPrintCopy(trx, target.fileId, {
        key,
        sizeBytes: copy.bytes.length,
        sha256: createHash('sha256').update(copy.bytes).digest('base64'),
      }),
  );
  // The row changed while the copy was made: read it again to say why.
  if (!done) {
    const now = await readPrintRow(db, target.fileId);
    if (now?.printState === 'made') {
      deps.logger.info(
        { event: 'print_copy_exists', ...fieldsOf(target, row) },
        'print copy exists',
      );
      return 'exists';
    }
    return skip(
      db,
      deps,
      target,
      row,
      now === undefined || now.state !== 'checked' ? (now?.state ?? 'not_found') : now.printState,
    );
  }
  deps.logger.info({ event: 'print_copy_made', ...fieldsOf(target, row) }, 'print copy made');
  return 'made';
}

// The last attempt failed, or an error that a retry cannot fix: the row gets `failed`, with its
// audit row, then the error goes on.
// A row that cannot be read or changed now stays `none`: the sweep adds its job again.
async function markFailed(
  db: Kysely<unknown>,
  deps: PrintJobDeps,
  target: Target,
  code: PrintJobErrorCode,
): Promise<void> {
  try {
    const row = await readPrintRow(db, target.fileId);
    if (row === undefined) return;
    await audited(
      db,
      auditContext(target, row, 'application.file_print_copy_failed', { code }),
      (trx) => setPrintState(trx, target.fileId, 'failed'),
    );
    deps.logger.error(
      { event: 'print_copy_failed', ...fieldsOf(target, row), code },
      'print copy failed',
    );
  } catch (error) {
    deps.logger.error(
      {
        event: 'print_copy_not_marked',
        driveCode: target.driveCode,
        fileId: target.fileId,
        jobId: target.jobId,
        ...errorFields(error),
      },
      'print copy not marked',
    );
  }
}

async function runOnDrive(
  db: Kysely<unknown>,
  deps: PrintJobDeps,
  target: Target,
  lastAttempt: boolean,
): Promise<PrintJobResult> {
  try {
    return await runSteps(db, deps, target);
  } catch (raw) {
    const error = jobError(raw);
    // Each error of the last attempt marks the row, so no row stays `none` with no job. An error
    // that a retry cannot fix marks it at once.
    if (lastAttempt || isPermanentPrintError(error)) {
      const code = error instanceof PrintJobError ? error.code : 'internal_error';
      await markFailed(db, deps, target, code);
    }
    throw error;
  }
}

async function runSteps(
  db: Kysely<unknown>,
  deps: PrintJobDeps,
  target: Target,
): Promise<PrintJobResult> {
  const row = await readPrintRow(db, target.fileId);
  if (row === undefined) {
    deps.logger.info(
      {
        event: 'print_copy_skipped',
        driveCode: target.driveCode,
        fileId: target.fileId,
        jobId: target.jobId,
        reason: 'not_found',
      },
      'print copy skipped',
    );
    return 'skipped';
  }
  if (row.slot !== 'photo' && row.slot !== 'signature') {
    deps.logger.info(
      { event: 'print_copy_skipped', ...fieldsOf(target, row), reason: 'not_image' },
      'print copy skipped',
    );
    return 'skipped';
  }
  if (row.printState === 'made') {
    deps.logger.info({ event: 'print_copy_exists', ...fieldsOf(target, row) }, 'print copy exists');
    return 'exists';
  }
  // `skipped` or `failed` before: the job has nothing to do and writes nothing.
  if (row.printState !== 'none') {
    deps.logger.info(
      { event: 'print_copy_skipped', ...fieldsOf(target, row), reason: row.printState },
      'print copy skipped',
    );
    return 'skipped';
  }
  if (row.state !== 'checked') return skip(db, deps, target, row, row.state);
  return makeCopy(db, deps, target, row);
}

/** lastAttempt: the processor gives job.attemptsMade + 1 >= (job.opts.attempts ?? 1). */
export async function runPrintCopy(
  deps: PrintJobDeps,
  data: { driveCode: string; fileId: string },
  run: { jobId: string; lastAttempt: boolean },
): Promise<PrintJobResult> {
  const { driveCode, fileId } = parsePrintJobData(data);
  const target: Target = { driveCode, fileId, jobId: run.jobId };
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  try {
    const ref = (await databases.list()).find((r) => r.driveCode === driveCode);
    if (ref?.state !== 'ready') throw new PrintJobError('drive_not_ready');
    return await runOnDrive(databases.open(ref), deps, target, run.lastAttempt);
  } finally {
    // An error of the close does not hide the error of the job.
    await databases.close().catch(() => undefined);
  }
}
