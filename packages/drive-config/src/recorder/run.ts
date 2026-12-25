// The recorder (R1-108): it takes 1 request at a time, trusts no value of the API, checks all again
// and records the version with the login prb_recorder. It never makes a drive database. A log line
// has only IDs, the drive code, the version, a code and a SQLSTATE (design §16).
import { isUnavailable, openDatabase, parseConnectionUrl } from '@prb/audit';
import { encodeUtf8, sha256Hex } from '@prb/drives';
import { listAreaMasters } from '@prb/profile';
import { findStaffRoleAndStatus } from '@prb/staff';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { Worker } from 'node:worker_threads';
import type { SourceTexts } from '../draft/results.js';
import { recordOptions } from '../record-options.js';
import { driveState, recordVersion } from '../record-version.js';
import type { Version } from '../record-version.js';
import type { CentralTables, ResultCode } from '../tables.js';
import type { CheckAnswer, CheckTask } from './check.js';
import type { RecorderSettings } from './settings.js';
import {
  claimRequest,
  endRequest,
  lockDrive,
  readRequestDraft,
  readSourceVersion,
  storedVersion,
  unlockDrive,
} from './store.js';
import type { ClaimedRequest, RequestDraft, RequestEnd } from './store.js';

type Db = Kysely<CentralTables>;

/** The tries of 1 request. The next claim ends it. */
const MAX_ATTEMPTS = 5;
const CHECK_TIMEOUT_MS = 60_000;
/** More than the lock wait of `lockDrive`. */
const STATEMENT_TIMEOUT_MS = 150_000;
/** The heap of the worker thread. */
const CHECK_MEMORY_MB = 512;

/** The connection codes that a log line may show. `EPIPE` has the form of a SQLSTATE. */
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EPIPE',
]);
const SQL_STATE = /^[0-9A-Z]{5}$/;

export type RecorderLog = (line: {
  event: string;
  level: 'info' | 'warn' | 'error';
  requestId?: string;
  draftId?: string;
  driveCode?: string;
  version?: number;
  code?: string;
  sqlState?: string;
}) => void;

export type RunResult =
  | { kind: 'idle' }
  | {
      kind: 'done';
      requestId: string;
      state: 'recorded' | 'refused' | 'failed' | 'queued';
      code: ResultCode | null;
    };

export interface RecorderDeps {
  log: RecorderLog;
  /** Default: 60 s. */
  checkTimeoutMs?: number;
  /** The file of the worker thread; the tests run it from `dist`. */
  workerUrl?: URL;
}

export interface Recorder {
  /** Takes at most 1 request. Call it again only after its end. */
  runOnce(): Promise<RunResult>;
  close(): Promise<void>;
}

/**
 * Why the recorder cannot start. `not_record_login`: the login is wrong, a new try does not help.
 * `database_unavailable`: the caller tries again.
 */
export class RecorderRefused extends Error {
  constructor(readonly code: 'not_record_login' | 'database_unavailable') {
    super(code);
    this.name = 'RecorderRefused';
  }
}

/** Only for the tests: a step of a run, before it goes on. An error is a fault of the run. */
export interface RunHooks {
  onStep?: (step: 'before-insert-transaction' | 'version-inserted') => Promise<void> | void;
}

interface Run {
  db: Db;
  request: ClaimedRequest;
}

function hashOf(text: string): string {
  return sha256Hex(encodeUtf8(text));
}

function refuse(code: ResultCode, expected: number | null = null): RequestEnd {
  return { state: 'refused', code, expected };
}

const RECORDED: RequestEnd = { state: 'recorded', code: null, expected: null };

/** The code of an error for a log line, never its message. */
function errorFields(error: unknown): { code: string } | { sqlState: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (typeof code === 'string') {
    if (CONNECTION_CODES.has(code)) {
      return { code };
    }
    if (SQL_STATE.test(code)) {
      return { sqlState: code };
    }
  }
  return { code: isUnavailable(error) ? 'connection_lost' : 'unexpected_error' };
}

/** Steps 2 and 3: the draft is the one that the sender sent. */
function draftProblem(request: ClaimedRequest, draft: RequestDraft | undefined): ResultCode | null {
  if (
    draft?.state !== 'sent' ||
    draft.driveCode !== request.driveCode ||
    draft.version !== request.version ||
    draft.revision !== request.draftRevision
  ) {
    return 'draft_not_sent';
  }
  if (draft.tooLarge) {
    return 'content_too_large';
  }
  return draft.hasSet ? null : 'test_candidates_missing';
}

/** The 3 texts of the draft with the hashes of the request, or `null`. */
function sentTexts(request: ClaimedRequest, draft: RequestDraft): SourceTexts | null {
  const { config, candidates, openPoints } = draft;
  const same =
    config !== null &&
    candidates !== null &&
    hashOf(config) === request.contentHash &&
    hashOf(candidates) === request.candidatesHash &&
    (openPoints === null ? null : hashOf(openPoints)) === request.openPointsHash;
  return same ? { content: config, candidates, openPoints } : null;
}

/** The sender is an active super admin now, and the reason has the rule of the command. */
async function requesterAllowed(db: Db, request: ClaimedRequest): Promise<boolean> {
  const staff = await findStaffRoleAndStatus(db as unknown as Kysely<unknown>, request.requestedBy);
  return (
    staff?.role === 'super_admin' &&
    staff.status === 'active' &&
    recordOptions(request.requestedBy, request.reason) !== null
  );
}

/** The recorded source version of the draft, or `null` when the draft cannot come from it. */
async function sourceTexts(run: Run, draft: RequestDraft): Promise<SourceTexts | null> {
  const { driveCode, version } = run.request;
  // A live drive never gets the rules of another drive (R27).
  if (version > 1 && draft.sourceDrive !== driveCode) {
    return null;
  }
  const source = await readSourceVersion(run.db, {
    driveCode: draft.sourceDrive,
    version: draft.sourceVersion,
  });
  if (
    source === undefined ||
    source.contentHash !== draft.sourceHash ||
    hashOf(source.content) !== draft.sourceHash
  ) {
    return null;
  }
  const { content, candidates, openPoints } = source;
  return { content, candidates, openPoints };
}

/**
 * Runs the checks of the texts in a worker thread: a text that takes all time or memory stops only
 * this thread. A time-out, an error and an end with no answer give `check_timeout`.
 */
function checkInThread(
  task: CheckTask,
  options: { url: URL; timeoutMs: number },
): Promise<CheckAnswer> {
  const { url, timeoutMs } = options;
  return new Promise((resolve) => {
    const thread = new Worker(url, {
      workerData: task,
      env: {},
      execArgv: [],
      stdin: false,
      resourceLimits: { maxOldGenerationSizeMb: CHECK_MEMORY_MB },
    });
    const stop = (): void => {
      clearTimeout(timer);
      void thread.terminate();
    };
    const fail = (): void => {
      stop();
      resolve({ ok: false, code: 'check_timeout' });
    };
    const timer = setTimeout(fail, timeoutMs);
    thread.on('message', (answer: CheckAnswer) => {
      stop();
      resolve(answer);
    });
    // The listener of `error` stays: an error after the end must not stop the process.
    thread.on('error', fail);
    thread.on('messageerror', fail);
    thread.on('exit', fail);
  });
}

/** Steps 1 to 9 of a claimed request, and what a test and a caller set. */
interface RunContext {
  settings: RecorderSettings;
  hooks: RunHooks;
  workerUrl: URL;
  checkTimeoutMs: number;
}

/** Step 7: the checks of the texts, with the area codes of the master tables. */
async function checkTexts(
  run: Run,
  texts: { draft: SourceTexts; source: SourceTexts },
  context: RunContext,
): Promise<CheckAnswer> {
  const { request } = run;
  const masters = await listAreaMasters(run.db as unknown as Kysely<unknown>);
  const answer = await checkInThread(
    {
      driveCode: request.driveCode,
      version: request.version,
      ...texts,
      areaCodes: {
        districts: new Set(masters.districts.map((row) => row.code)),
        subdivisions: new Set(masters.subdivisions.map((row) => row.code)),
      },
    },
    { url: context.workerUrl, timeoutMs: context.checkTimeoutMs },
  );
  // The stored text is the canonical one, so the loader must give its hash.
  return answer.ok && answer.contentHash !== request.contentHash
    ? { ok: false, code: 'content_changed' }
    : answer;
}

/** Step 8: the insert of the version, below the lock of the drive. */
async function insertRecord(run: Run, record: Version, hooks: RunHooks): Promise<RequestEnd> {
  const { db, request } = run;
  const { driveCode } = request;
  await lockDrive(db, driveCode);
  try {
    const state = await driveState(db, driveCode);
    if (state !== 'ready') {
      return refuse(state === undefined ? 'drive_not_found' : 'drive_not_ready');
    }
    await hooks.onStep?.('before-insert-transaction');
    const result = await recordVersion(db, record, {
      actor: request.requestedBy,
      reason: request.reason,
      requestId: request.id,
      backfill: false,
    });
    if ('expected' in result) {
      return refuse('version_gap', result.expected);
    }
    if ('code' in result) {
      return refuse(result.code);
    }
    if (result.recorded) {
      await hooks.onStep?.('version-inserted');
      return RECORDED;
    }
    // An equal version came in between. `recordVersion` does not compare the test set.
    return (await storedVersion(db, request)) === 'equal' ? RECORDED : refuse('version_conflict');
  } finally {
    await unlockDrive(db, driveCode);
  }
}

/** Steps 2 to 8: the end of a claimed request. */
async function decide(run: Run, context: RunContext): Promise<RequestEnd> {
  const { db, request } = run;
  const { driveCode, version } = request;
  const draft = await readRequestDraft(db, request.draftId);
  const problem = draftProblem(request, draft);
  if (draft === undefined || problem !== null) {
    return refuse(problem ?? 'draft_not_sent');
  }
  const texts = sentTexts(request, draft);
  if (texts === null) {
    return refuse('content_changed');
  }
  // Before the limit of the tries: a recorded version never has an open draft (R18).
  const stored = await storedVersion(db, request);
  if (stored !== 'none') {
    return stored === 'equal' ? RECORDED : refuse('version_conflict');
  }
  if (request.attempts > MAX_ATTEMPTS) {
    return { state: 'failed', code: 'too_many_attempts', expected: null };
  }
  if (!(await requesterAllowed(db, request))) {
    return refuse('requester_not_allowed');
  }
  if (context.settings.reservedDriveCodes.has(driveCode)) {
    return refuse('drive_code_reserved');
  }
  const source = await sourceTexts(run, draft);
  if (source === null) {
    return refuse('not_editable_changed');
  }
  const answer = await checkTexts(run, { draft: texts, source }, context);
  if (!answer.ok) {
    return refuse(answer.code);
  }
  const record: Version = {
    driveCode,
    version,
    contentHash: answer.contentHash,
    rulesVersion: answer.rulesVersion,
    ...texts,
  };
  return insertRecord(run, record, context.hooks);
}

/** The fields of a log line that name the request. */
function requestFields(request: ClaimedRequest) {
  const { id, draftId, driveCode, version } = request;
  return { requestId: id, draftId, driveCode, version };
}

/** Only a login that can add a version and that is not the owner login or a superuser. */
async function isRecordLogin(db: Db): Promise<boolean> {
  // The grant is for columns, so has_table_privilege gives false for the correct login.
  const result = await sql<{ ok: boolean }>`select
    not pg_has_role(session_user, 'prb_owner', 'MEMBER')
      and has_any_column_privilege(session_user, 'public.drive_config_version', 'INSERT')
    as ok`.execute(db);
  return result.rows[0]?.ok === true;
}

/** `openRecorder` with the hooks of the tests. */
export async function openRecorderWith(
  settings: RecorderSettings,
  deps: RecorderDeps,
  hooks: RunHooks,
): Promise<Recorder> {
  const { log } = deps;
  const context: RunContext = {
    settings,
    hooks,
    workerUrl: deps.workerUrl ?? new URL('./check-worker.js', import.meta.url),
    checkTimeoutMs: deps.checkTimeoutMs ?? CHECK_TIMEOUT_MS,
  };
  const target = parseConnectionUrl(settings.databaseUrl);
  const db = openDatabase<CentralTables>(target, 1, { statementTimeoutMs: STATEMENT_TIMEOUT_MS });
  let allowed: boolean | null = null;
  try {
    allowed = await isRecordLogin(db);
  } catch (error) {
    log({ event: 'recorder_fault', level: 'error', ...errorFields(error) });
  }
  if (allowed !== true) {
    await db.destroy();
    throw new RecorderRefused(allowed === null ? 'database_unavailable' : 'not_record_login');
  }
  if (settings.reservedDriveCodes.size === 0) {
    log({ event: 'recorder_no_reserved_codes', level: 'warn' });
  }

  /** The steps on 1 connection. */
  async function steps(pinned: Db): Promise<RunResult> {
    const request = await claimRequest(pinned);
    if (request === undefined) {
      return { kind: 'idle' };
    }
    const end = await decide({ db: pinned, request }, context);
    await endRequest(pinned, request, end);
    const { state, code } = end;
    log({
      event: 'recorder_request_done',
      level: state === 'failed' ? 'error' : 'info',
      ...requestFields(request),
      code: code ?? state,
    });
    return { kind: 'done', requestId: request.id, state, code };
  }

  return {
    runOnce: () => db.connection().execute(steps),
    close: () => db.destroy(),
  };
}

/** Connects and checks the login. Throws RecorderRefused. */
export function openRecorder(settings: RecorderSettings, deps: RecorderDeps): Promise<Recorder> {
  return openRecorderWith(settings, deps, {});
}
