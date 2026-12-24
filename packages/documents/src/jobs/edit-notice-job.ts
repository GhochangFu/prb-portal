// The job `edit-notice` (R1-22 item plan P19; design §18): 1 SMS and 1 e-mail after a saved edit
// of a submitted application. It is the form of the job `confirmation`: the job reads the row at
// run time, adds the 2 notification jobs first, with job IDs that come from the drive, the
// application, the edit number and the channel, and then writes the 2 application_message rows of
// kind 'edit' with the edit number. Thus a run after a stop adds no second message. The notice is
// for the latest edit only (the edit_count of the row, not the editNo of the job data). The text
// has the application number only: no changed value and no name. It is in English for each language
// of the candidate (R1-110). A log line has only the fields of R1-17 L9: never a recipient, a number
// or a message text.
import { findAccountById } from '@prb/accounts';
import { errorFields, openAuditDatabases, withAudit } from '@prb/audit';
import { NotifyError, type EnqueueInput } from '@prb/notify';
import type { Kysely } from 'kysely';
import {
  uuidOf,
  type ConfirmationJobDeps,
  type ConfirmationJobResult,
} from './confirmation-job.js';
import { DocumentJobError, documentJobErrorOf, isPermanentDocumentError } from './errors.js';
import { parseDocumentJobData, type DocumentJobData } from './queue.js';
import { countMessages, insertMessages, languageOf, readDocumentApplication } from './rows.js';

/** The purpose of the notification log of an edit notice. */
export const EDIT_NOTICE_PURPOSE = 'application_edit_notice';

const ACTOR = 'documents';

/**
 * A UUID text made from sha256('edit:<driveCode>:<applicationId>:<editNo>:<channel>'): the first 32
 * hex characters as 8-4-4-4-12 (the form of confirmationJobId, with the edit number).
 */
export function editNoticeJobId(
  driveCode: string,
  applicationId: string,
  editNo: number,
  channel: 'sms' | 'email',
): string {
  return uuidOf(`edit:${driveCode}:${applicationId}:${String(editNo)}:${channel}`);
}

interface EditNoticeMessage {
  channel: 'sms' | 'email';
  state: 'queued' | 'skipped';
  templateCode: string;
  /** Only for the state 'queued'. */
  input?: EnqueueInput;
}

const SMS_CODE = 'application_edited_sms_en';
const EMAIL_CODE = 'application_edited_email_en';

/** The 2 messages of an edit. The only variable is the application number. */
function editNoticeMessagesOf(input: {
  driveCode: string;
  applicationId: string;
  applicationNo: string;
  editNo: number;
  mobile: string;
  email: string;
}): EditNoticeMessage[] {
  const { driveCode, applicationId, editNo } = input;
  const variables = { applicationNo: input.applicationNo };
  const sms: EditNoticeMessage = {
    channel: 'sms',
    state: 'queued',
    templateCode: SMS_CODE,
    input: {
      templateCode: SMS_CODE,
      channel: 'sms',
      recipient: input.mobile,
      variables,
      purpose: EDIT_NOTICE_PURPOSE,
      jobId: editNoticeJobId(driveCode, applicationId, editNo, 'sms'),
    },
  };
  if (input.email === '') {
    return [sms, { channel: 'email', state: 'skipped', templateCode: EMAIL_CODE }];
  }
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
        variables,
        purpose: EDIT_NOTICE_PURPOSE,
        jobId: editNoticeJobId(driveCode, applicationId, editNo, 'email'),
      },
    },
  ];
}

/** The fields of the log lines of 1 run (L9). */
interface LogFields {
  driveCode?: string;
  applicationId?: string;
  jobId: string;
  language?: 'en' | 'bn';
  editNo?: number;
}

// The insert made no row: the audit event rolls back.
class NoRowMade extends Error {
  constructor() {
    super('no_row_made');
    this.name = 'NoRowMade';
  }
}

/**
 * The notice of the latest edit. `not_found`: no row. `not_complete`: no submit or no edit.
 * `exists`: the 2 rows of the edit exist. lastAttempt: the processor gives
 * job.attemptsMade + 1 >= (job.opts.attempts ?? 1).
 */
export async function runEditNotice(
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
      deps.logger.error({ ...line, event: 'edit_notice_failed' }, 'edit notice failed');
    } else {
      deps.logger.warn({ ...line, event: 'edit_notice_retry' }, 'edit notice retry');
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
      { ...fields, event: 'edit_notice_skipped', reason: 'not_found' },
      'edit notice skipped',
    );
    return { status: 'not_found' };
  }
  if (row.submittedAt === null || row.editCount === 0) {
    deps.logger.info(
      { ...fields, event: 'edit_notice_skipped', reason: 'not_complete' },
      'edit notice skipped',
    );
    return { status: 'not_complete' };
  }
  const editNo = row.editCount;
  fields.editNo = editNo;
  if ((await countMessages(db, target.applicationId, 'edit', editNo)) >= 2) {
    deps.logger.info({ ...fields, event: 'edit_notice_exists' }, 'edit notice exists');
    return { status: 'exists' };
  }
  const notifier = deps.notifier;
  if (notifier === null) throw new DocumentJobError('notify_disabled');
  // The language of the candidate: only for the log line.
  fields.language = languageOf(row.declaration);

  // The contact of the account at the run time of the job: only the mobile and the e-mail.
  const account =
    row.candidateId === null ? undefined : await findAccountById(central, row.candidateId);
  if (account === undefined) throw new DocumentJobError('account_not_found');

  const messages = editNoticeMessagesOf({
    driveCode: target.driveCode,
    applicationId: target.applicationId,
    applicationNo: row.applicationNo,
    editNo,
    mobile: account.mobile,
    email: account.email,
  });
  for (const message of messages) {
    if (message.input === undefined) continue;
    await notifier.enqueue(message.input);
    deps.hooks?.afterEnqueue?.(message.channel);
  }

  const queuedAt = (deps.now ?? (() => new Date()))();
  const made = await insertAudited(db, target, run, editNo, messages, queuedAt);
  if (!made) {
    deps.logger.info({ ...fields, event: 'edit_notice_exists' }, 'edit notice exists');
    return { status: 'exists' };
  }
  deps.hooks?.afterInsert?.();
  deps.logger.info({ ...fields, event: 'edit_notice_queued' }, 'edit notice queued');
  return { status: 'queued' };
}

async function insertAudited(
  db: Kysely<unknown>,
  target: DocumentJobData,
  run: { jobId: string },
  editNo: number,
  messages: readonly EditNoticeMessage[],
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
        action: 'application.edit_notice_queued',
        objectType: 'application_message',
        objectId: target.applicationId,
        // The edit number and the channel states only: no recipient, no job ID, no value.
        newValue: {
          editNo,
          channels: messages.map((message) => ({
            channel: message.channel,
            state: message.state,
          })),
        },
      },
      async (trx) => {
        const count = await insertMessages(
          trx,
          target.applicationId,
          'edit',
          editNo,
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
