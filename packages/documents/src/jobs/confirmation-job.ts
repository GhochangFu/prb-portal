// The job `confirmation` (R1-17 lead decisions L3, L6, planner decision P1): 1 confirmation SMS and
// 1 confirmation e-mail of a complete application (state 'submitted' and payment_state
// 'not_required' or 'paid'). The job reads the row at run time. It adds the 2 notification jobs
// first, with job IDs that come from the drive, the application and the channel, and then writes
// the 2 application_message rows. Thus a run after a stop adds no second message: the queue does
// not add a job with an ID that it keeps, and the notification processor refuses a second send of
// a job ID. The messages are in English for each language of the candidate (R1-110). A log line has
// only the fields of L9: never a recipient, a number or a message text.
import { createHash } from 'node:crypto';
import { findAccountById } from '@prb/accounts';
import { errorFields, openAuditDatabases, withAudit } from '@prb/audit';
import { readConfigVersion } from '@prb/drive-config/read';
import { NotifyError, type EnqueueInput, type Notifier } from '@prb/notify';
import type { Kysely } from 'kysely';
import { DocumentJobError, documentJobErrorOf, isPermanentDocumentError } from './errors.js';
import type { DocumentsLogger } from './pdf-job.js';
import { parseDocumentJobData, type DocumentJobData } from './queue.js';
import { countMessages, insertMessages, languageOf, readDocumentApplication } from './rows.js';

export const CONFIRMATION_PURPOSE = 'application_confirmation';

const ACTOR = 'documents';
/** The longest drive name of an e-mail variable (the limit of an e-mail value of @prb/notify). */
const DRIVE_NAME_MAX = 200;
const COMPLETE_PAYMENT_STATES: readonly string[] = ['not_required', 'paid'];

/**
 * A UUID text made from sha256('confirmation:<driveCode>:<applicationId>:<channel>'): the first 32
 * hex characters as 8-4-4-4-12.
 */
export function confirmationJobId(
  driveCode: string,
  applicationId: string,
  channel: 'sms' | 'email',
): string {
  return uuidOf(`confirmation:${driveCode}:${applicationId}:${channel}`);
}

/** A UUID text made from sha256(text): the first 32 hex characters as 8-4-4-4-12. */
export function uuidOf(text: string): string {
  const hex = createHash('sha256').update(text).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

export interface ConfirmationMessage {
  channel: 'sms' | 'email';
  state: 'queued' | 'skipped';
  templateCode: string;
  /** Only for the state 'queued'. */
  input?: EnqueueInput;
}

const SMS_CODE = 'application_complete_sms_en';
const EMAIL_CODE = 'application_complete_email_en';

/** The 2 messages of an application. No candidate name. `driveName` is cut to 200 code points. */
export function confirmationMessagesOf(input: {
  driveCode: string;
  applicationId: string;
  applicationNo: string;
  /** The English name of the drive. */
  driveName: string;
  mobile: string;
  email: string;
}): ConfirmationMessage[] {
  const sms: ConfirmationMessage = {
    channel: 'sms',
    state: 'queued',
    templateCode: SMS_CODE,
    input: {
      templateCode: SMS_CODE,
      channel: 'sms',
      recipient: input.mobile,
      variables: { applicationNo: input.applicationNo },
      purpose: CONFIRMATION_PURPOSE,
      jobId: confirmationJobId(input.driveCode, input.applicationId, 'sms'),
    },
  };
  if (input.email === '') {
    return [sms, { channel: 'email', state: 'skipped', templateCode: EMAIL_CODE }];
  }
  const driveName = Array.from(input.driveName).slice(0, DRIVE_NAME_MAX).join('');
  return [
    sms,
    {
      channel: 'email',
      state: 'queued',
      templateCode: EMAIL_CODE,
      input: {
        templateCode: EMAIL_CODE,
        channel: 'email',
        recipient: input.email,
        variables: { applicationNo: input.applicationNo, driveName },
        purpose: CONFIRMATION_PURPOSE,
        jobId: confirmationJobId(input.driveCode, input.applicationId, 'email'),
      },
    },
  ];
}

export interface ConfirmationJobDeps {
  centralDatabaseUrl: string;
  /** null: the notification settings are not set (DocumentJobError('notify_disabled')). */
  notifier: Notifier | null;
  logger: DocumentsLogger;
  now?: () => Date;
  /** Tests only: called after each enqueue and after the insert. */
  hooks?: { afterEnqueue?: (channel: 'sms' | 'email') => void; afterInsert?: () => void };
}

export interface ConfirmationJobResult {
  status: 'queued' | 'exists' | 'not_complete' | 'not_found';
}

/** The fields of the log lines of 1 run (L9). */
interface LogFields {
  driveCode?: string;
  applicationId?: string;
  jobId: string;
  language?: 'en' | 'bn';
}

// The insert made no row: the audit event rolls back.
class NoRowMade extends Error {
  constructor() {
    super('no_row_made');
    this.name = 'NoRowMade';
  }
}

/** lastAttempt: the processor gives job.attemptsMade + 1 >= (job.opts.attempts ?? 1). */
export async function runConfirmation(
  deps: ConfirmationJobDeps,
  data: DocumentJobData,
  run: { jobId: string; lastAttempt: boolean },
): Promise<ConfirmationJobResult> {
  const fields: LogFields = { jobId: run.jobId };
  try {
    const target = parseDocumentJobData(data);
    fields.driveCode = target.driveCode;
    fields.applicationId = target.applicationId;
    const databases = openAuditDatabases(deps.centralDatabaseUrl);
    try {
      const ref = (await databases.list()).find((item) => item.driveCode === target.driveCode);
      if (ref?.state !== 'ready') throw new DocumentJobError('drive_not_ready');
      return await runOnDrive(deps, databases.central, databases.open(ref), target, run, fields);
    } finally {
      // An error of the close does not hide the error of the job.
      await databases.close().catch(() => undefined);
    }
  } catch (raw) {
    const error = documentJobErrorOf(raw);
    // A NotifyError: the line has its code (a fixed code, never a value).
    const code = raw instanceof NotifyError ? raw.code : error.code;
    const line = { ...fields, errorCode: code, errorName: errorFields(raw).errorName };
    if (run.lastAttempt || isPermanentDocumentError(error)) {
      deps.logger.error({ ...line, event: 'confirmation_failed' }, 'confirmation failed');
    } else {
      deps.logger.warn({ ...line, event: 'confirmation_retry' }, 'confirmation retry');
    }
    throw error;
  }
}

async function runOnDrive(
  deps: ConfirmationJobDeps,
  central: Kysely<unknown>,
  db: Kysely<unknown>,
  target: DocumentJobData,
  run: { jobId: string },
  fields: LogFields,
): Promise<ConfirmationJobResult> {
  const row = await readDocumentApplication(db, target.applicationId);
  if (row === undefined) {
    deps.logger.info(
      { ...fields, event: 'confirmation_skipped', reason: 'not_found' },
      'confirmation skipped',
    );
    return { status: 'not_found' };
  }
  if (
    row.submittedAt === null ||
    row.state !== 'submitted' ||
    row.paymentState === null ||
    !COMPLETE_PAYMENT_STATES.includes(row.paymentState)
  ) {
    deps.logger.info(
      { ...fields, event: 'confirmation_skipped', reason: 'not_complete' },
      'confirmation skipped',
    );
    return { status: 'not_complete' };
  }
  if ((await countMessages(db, target.applicationId, 'confirmation', 0)) >= 2) {
    deps.logger.info({ ...fields, event: 'confirmation_exists' }, 'confirmation exists');
    return { status: 'exists' };
  }
  const notifier = deps.notifier;
  if (notifier === null) throw new DocumentJobError('notify_disabled');

  if (row.configVersion === null) throw new DocumentJobError('config_unreadable');
  const version = await readConfigVersion(central, target.driveCode, row.configVersion);
  if (!version.ok) throw new DocumentJobError('config_unreadable');
  // The language of the candidate: only for the audit value and the log line.
  const language = languageOf(row.declaration);
  fields.language = language;

  // The contact of the account at the run time of the job: only the mobile and the e-mail.
  const account =
    row.candidateId === null ? undefined : await findAccountById(central, row.candidateId);
  if (account === undefined) throw new DocumentJobError('account_not_found');

  const messages = confirmationMessagesOf({
    driveCode: target.driveCode,
    applicationId: target.applicationId,
    applicationNo: row.applicationNo,
    driveName: version.facts.names.en,
    mobile: account.mobile,
    email: account.email,
  });
  for (const message of messages) {
    if (message.input === undefined) continue;
    await notifier.enqueue(message.input);
    deps.hooks?.afterEnqueue?.(message.channel);
  }

  const queuedAt = (deps.now ?? (() => new Date()))();
  const made = await insertAudited(db, target, run, language, messages, queuedAt);
  if (!made) {
    deps.logger.info({ ...fields, event: 'confirmation_exists' }, 'confirmation exists');
    return { status: 'exists' };
  }
  deps.hooks?.afterInsert?.();
  deps.logger.info({ ...fields, event: 'confirmation_queued' }, 'confirmation queued');
  return { status: 'queued' };
}

async function insertAudited(
  db: Kysely<unknown>,
  target: DocumentJobData,
  run: { jobId: string },
  language: 'en' | 'bn',
  messages: readonly ConfirmationMessage[],
  queuedAt: Date,
): Promise<boolean> {
  try {
    await withAudit(
      db,
      {
        actorId: ACTOR,
        actorRole: 'system',
        ip: null,
        device: null,
        requestId: run.jobId,
        action: 'application.confirmation_queued',
        objectType: 'application_message',
        objectId: target.applicationId,
        // No recipient, no job ID and no application number.
        newValue: {
          language,
          channels: messages.map((message) => ({
            channel: message.channel,
            state: message.state,
            templateCode: message.templateCode,
          })),
        },
      },
      async (trx) => {
        const count = await insertMessages(
          trx,
          target.applicationId,
          'confirmation',
          0,
          messages.map((message) => ({
            channel: message.channel,
            state: message.state,
            jobId: message.input?.jobId ?? null,
            templateCode: message.templateCode,
            queuedAt,
          })),
        );
        if (count === 0) throw new NoRowMade();
        return count;
      },
    );
    return true;
  } catch (error) {
    if (error instanceof NoRowMade) return false;
    throw error;
  }
}
