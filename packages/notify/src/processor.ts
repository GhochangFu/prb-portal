// The processor of a notification job (design 16, 18). It decrypts the job, sends 1 message
// through the adapter of the channel and writes 1 row of notification_log. A transient error gives
// a retry (BullMQ), a permanent error or a bad job stops the job, and an expired OTP is not sent.
// The row has the text that the adapter got (R1-113, owner decision D1).
// No log line and no job error holds a recipient, a text, a code or the message of an adapter
// error: a job error is a clean error whose message is a code. The e-mail adapter gets the job ID as
// `reference`: a retry sends the same reference.
import { errorFields } from '@prb/audit';
import { UnrecoverableError } from 'bullmq';
import type {
  EmailAdapter,
  EmailMessage,
  SendResult,
  SmsAdapter,
  SmsMessage,
} from './adapters/types.js';
import type { NotifyConfig } from './config.js';
import { NotifyError, PermanentSendError, TransientSendError } from './errors.js';
import { NOTIFICATION_JOB, decryptJobPayload } from './job.js';
import type { JobPayload } from './job.js';
import type { NotificationLogRow, NotificationLogStore } from './log-store.js';
import { maskRecipient, smsAddress } from './recipient.js';
import { createTemplateRenderer, templatesFor } from './templates.js';
import type { TemplateRegistry } from './templates.js';

export interface NotifyLogger {
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
  error(fields: object, message: string): void;
}

export interface NotificationJob {
  id?: string | undefined;
  name: string;
  data: unknown;
  attemptsMade: number; // the attempts before this one
  opts: { attempts?: number | undefined };
}

export type NotificationResult = { status: 'sent' | 'expired' | 'duplicate' };

export interface NotificationProcessorDeps {
  store: NotificationLogStore;
  config: NotifyConfig;
  logger: NotifyLogger;
  sms: SmsAdapter;
  email: EmailAdapter;
  templates?: TemplateRegistry; // default templatesFor(config.otpTtlSeconds)
  now?: () => Date;
}

// A job ID of the notifier: a UUID of randomUUID.
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INVALID_JOB = 'invalid_job_payload';
const EXPIRED = 'otp_expired';
const STORE_ERROR = 'log_store_error';
// The row of a staff password reset has no code (R1-113): a person who reads the database could use
// it against a staff account. The message has the code.
const HIDDEN_CODE_PURPOSE = 'staff_password_reset';
const HIDDEN_CODE = '******';

// The fields of the log lines of 1 job. The payload fields only when the payload is readable.
interface JobFields {
  jobId?: string;
  attempt: number;
  channel?: string;
  templateCode?: string;
  purpose?: string;
  provider?: string;
}

type Outcome<T> = { ok: true; value: T } | { ok: false; error: unknown };

// The rendered message of a job, without its recipient.
type Rendered =
  | { channel: 'sms'; message: Omit<SmsMessage, 'to'> }
  | { channel: 'email'; message: Pick<EmailMessage, 'subject' | 'text'> };

type SavedText = Pick<NotificationLogRow, 'subject' | 'messageText'>;
const NO_TEXT: SavedText = { subject: null, messageText: null };

// PostgreSQL cannot store U+0000. Null in its place: an insert that fails after the send gives a
// retry, thus a second message.
function storable(text: string): string | null {
  return text.includes('\u0000') ? null : text;
}

// The value or the error of a call. The caller makes a clean error from it: the error of an
// adapter or of the database never goes to a log line or to a job error.
async function settle<T>(call: () => Promise<T>): Promise<Outcome<T>> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return { ok: false, error };
  }
}

// The fields of a log line of a store error: the name and the string code, never the message.
function storeErrorFields(error: unknown): { errorName: string; causeCode?: string } {
  const { errorName, errorCode } = errorFields(error);
  return { errorName, ...(errorCode === undefined ? {} : { causeCode: errorCode }) };
}

export function createNotificationProcessor(
  deps: NotificationProcessorDeps,
): (job: NotificationJob) => Promise<NotificationResult> {
  const { store, config, logger } = deps;
  const registry = deps.templates ?? templatesFor(config.otpTtlSeconds);
  const renderer = createTemplateRenderer({ registry, entityId: config.smsDltEntityId });
  const now = deps.now ?? (() => new Date());

  function dltTemplateId(payload: JobPayload): string | null {
    if (payload.channel !== 'sms') return null;
    return (
      registry.sms.find((template) => template.code === payload.templateCode)?.dltTemplateId ?? null
    );
  }

  // The message of a job, or the error of the renderer.
  function render(payload: JobPayload, variables = payload.variables): Outcome<Rendered> {
    const { channel, templateCode } = payload;
    // An approved OTP text has the end time of its job (R1-110).
    const expiresAt = payload.expiresAt === null ? null : new Date(payload.expiresAt);
    try {
      const value: Rendered =
        channel === 'sms'
          ? { channel, message: renderer.renderSms(templateCode, variables, expiresAt) }
          : { channel, message: renderer.renderEmail(templateCode, variables) };
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  // The subject and the text for the row: as the adapter gets them, but with no code for a staff
  // password reset. Null when there is no text.
  function savedText(payload: JobPayload, rendered: Outcome<Rendered>): SavedText {
    const hide =
      payload.purpose === HIDDEN_CODE_PURPOSE && Object.hasOwn(payload.variables, 'code');
    const saved =
      rendered.ok && hide ? render(payload, { ...payload.variables, code: HIDDEN_CODE }) : rendered;
    if (!saved.ok) return NO_TEXT;
    const { channel, message } = saved.value;
    return {
      subject: channel === 'email' ? storable(message.subject) : null,
      messageText: storable(message.text),
    };
  }

  function send(payload: JobPayload, rendered: Rendered, jobId: string): Promise<SendResult> {
    if (rendered.channel === 'sms') {
      return deps.sms.send({ to: smsAddress(payload.recipient), ...rendered.message });
    }
    return deps.email.send({
      to: payload.recipient,
      from: config.emailFrom,
      ...rendered.message,
      reference: jobId,
    });
  }

  return async (job) => {
    const attempt = job.attemptsMade + 1;
    const last = attempt >= (job.opts.attempts ?? 1);
    const jobId = job.id;

    // A bad job: no row, because the worker cannot read the recipient.
    const refuse = (fields: JobFields): never => {
      logger.error(
        { event: 'notification_failed', ...fields, errorCode: INVALID_JOB },
        'notification failed',
      );
      throw new UnrecoverableError(INVALID_JOB);
    };
    if (jobId === undefined || !JOB_ID.test(jobId)) return refuse({ attempt });
    if (job.name !== NOTIFICATION_JOB) return refuse({ jobId, attempt });
    let payload: JobPayload;
    try {
      payload = decryptJobPayload(config.notifyJobKey, jobId, job.data);
    } catch {
      return refuse({ jobId, attempt });
    }

    const adapter = payload.channel === 'sms' ? deps.sms : deps.email;
    const fields: JobFields = {
      jobId,
      attempt,
      channel: payload.channel,
      templateCode: payload.templateCode,
      purpose: payload.purpose,
      provider: adapter.provider,
    };

    // A call of the store. An error gives 1 log line and a clean error: the job tries again
    // while it has attempts.
    const stored = async <T>(call: () => Promise<T>): Promise<T> => {
      const outcome = await settle(call);
      if (outcome.ok) return outcome.value;
      const line = { ...fields, errorCode: STORE_ERROR, ...storeErrorFields(outcome.error) };
      if (last) logger.error({ event: 'notification_failed', ...line }, 'notification failed');
      else logger.warn({ event: 'notification_retry', ...line }, 'notification retry');
      throw new Error(STORE_ERROR);
    };
    const rendered = render(payload);
    const text = savedText(payload, rendered);
    const row = (
      status: NotificationLogRow['status'],
      attempts: number,
      errorCode: string | null,
      providerMessageId: string | null,
    ): NotificationLogRow => ({
      jobId,
      purpose: payload.purpose,
      channel: payload.channel,
      templateCode: payload.templateCode,
      dltTemplateId: dltTemplateId(payload),
      recipientMasked: maskRecipient(payload.channel, payload.recipient),
      status,
      provider: adapter.provider,
      providerMessageId,
      attempts,
      errorCode,
      queuedAt: new Date(payload.queuedAt),
      finishedAt: now(),
      ...text,
      recipient: payload.recipient,
      expiresAt: payload.expiresAt === null ? null : new Date(payload.expiresAt),
    });
    const duplicate = (): NotificationResult => {
      logger.warn({ event: 'notification_duplicate', ...fields }, 'notification duplicate');
      return { status: 'duplicate' };
    };
    const failed = async (errorCode: string): Promise<void> => {
      await stored(() => store.insert(row('failed', attempt, errorCode, null)));
      logger.error({ event: 'notification_failed', ...fields, errorCode }, 'notification failed');
    };

    if (await stored(() => store.exists(jobId))) return duplicate();

    if (payload.expiresAt !== null && now().getTime() >= Date.parse(payload.expiresAt)) {
      const expired = row('expired', job.attemptsMade, EXPIRED, null);
      if (!(await stored(() => store.insert(expired)))) return duplicate();
      logger.warn({ event: 'notification_expired', ...fields }, 'notification expired');
      return { status: 'expired' };
    }

    const outcome = rendered.ok
      ? await settle(() => send(payload, rendered.value, jobId))
      : rendered;
    if (!outcome.ok) {
      const error = outcome.error;
      if (error instanceof NotifyError || error instanceof PermanentSendError) {
        // A permanent error never gives a retry: a retry sends again to an address that the
        // provider refused. If the insert of the row fails, the log line gets the fields of the
        // store error, and the job stops all the same.
        const insert = await settle(() => store.insert(row('failed', attempt, error.code, null)));
        const storeError = insert.ok
          ? {}
          : { storeError: STORE_ERROR, ...storeErrorFields(insert.error) };
        logger.error(
          { event: 'notification_failed', ...fields, errorCode: error.code, ...storeError },
          'notification failed',
        );
        throw new UnrecoverableError(error.code);
      }
      const errorCode = error instanceof TransientSendError ? error.code : 'send_error';
      if (!last) {
        logger.warn({ event: 'notification_retry', ...fields, errorCode }, 'notification retry');
      } else {
        await failed(errorCode);
      }
      throw new Error(errorCode);
    }

    const sent = row('sent', attempt, null, outcome.value.providerMessageId);
    if (!(await stored(() => store.insert(sent)))) return duplicate();
    logger.info({ event: 'notification_sent', ...fields }, 'notification sent');
    return { status: 'sent' };
  };
}
