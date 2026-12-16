// The notifier adds 1 encrypted job to the queue for each message (design 18). It checks the
// recipient, the template, the variables and the purpose before the queue. It never calls an
// adapter.
import { randomUUID } from 'node:crypto';
import { NotifyError } from './errors.js';
import { NOTIFICATION_JOB, PURPOSE_PATTERN, encryptJobPayload } from './job.js';
import type { EncryptedJobData, JobPayload } from './job.js';
import { CHANNELS, normalizeRecipient } from './recipient.js';
import type { Channel } from './recipient.js';
import { TEMPLATES, checkTemplateUse } from './templates.js';
import type { TemplateRegistry } from './templates.js';

const PRIORITY_OTP = 1;
const PRIORITY_OTHER = 10;
const KEEP_COMPLETED = 1000;
const KEEP_FAILED = 5000;
// A job ID of a caller: a lower-case UUID text (the pattern JOB_ID of processor.ts).
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface NotificationJobOptions {
  jobId: string;
  attempts: number;
  backoff: { type: 'exponential'; delay: number };
  priority: number;
  removeOnComplete: { count: number };
  removeOnFail: { count: number };
}

export interface NotificationQueue {
  add(name: string, data: EncryptedJobData, options: NotificationJobOptions): Promise<unknown>;
}

export interface EnqueueInput {
  templateCode: string;
  channel: Channel;
  recipient: string;
  variables: Record<string, string>;
  purpose: string;
  expiresAt?: Date; // given for an OTP: priority 1. Not given: priority 10
  /** R1-17: a job ID of the caller (a lower-case UUID text). Not given: randomUUID(). */
  jobId?: string;
}

export interface Notifier {
  enqueue(input: EnqueueInput): Promise<{ jobId: string }>;
}

export function createNotifier(deps: {
  queue: NotificationQueue;
  jobKey: Buffer;
  attempts: number;
  backoffMs: number;
  templates?: TemplateRegistry; // default TEMPLATES
  now?: () => Date; // default the real time
}): Notifier {
  const templates = deps.templates ?? TEMPLATES;
  const now = deps.now ?? (() => new Date());

  return {
    async enqueue(input) {
      const channel: unknown = input.channel;
      if (!CHANNELS.some((known) => known === channel)) throw new NotifyError('invalid_channel');
      const recipient = normalizeRecipient(input.channel, input.recipient);
      checkTemplateUse(templates, input.templateCode, input.channel, input.variables);
      const purpose: unknown = input.purpose;
      if (typeof purpose !== 'string' || !PURPOSE_PATTERN.test(purpose)) {
        throw new NotifyError('invalid_purpose');
      }
      const given: unknown = input.jobId;
      if (given !== undefined && (typeof given !== 'string' || !JOB_ID.test(given))) {
        throw new NotifyError('invalid_job_id');
      }
      const jobId = given ?? randomUUID();
      const payload: JobPayload = {
        templateCode: input.templateCode,
        channel: input.channel,
        recipient,
        variables: { ...input.variables },
        purpose,
        expiresAt: input.expiresAt === undefined ? null : input.expiresAt.toISOString(),
        queuedAt: now().toISOString(),
      };
      await deps.queue.add(NOTIFICATION_JOB, encryptJobPayload(deps.jobKey, jobId, payload), {
        jobId,
        attempts: deps.attempts,
        backoff: { type: 'exponential', delay: deps.backoffMs },
        priority: input.expiresAt === undefined ? PRIORITY_OTHER : PRIORITY_OTP,
        removeOnComplete: { count: KEEP_COMPLETED },
        removeOnFail: { count: KEEP_FAILED },
      });
      return { jobId };
    },
  };
}
