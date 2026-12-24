// The store of the table notification_log in prb_central (design 18). Only this package uses the
// table. A row holds the masked recipient and, since R1-113 (owner decision D1), the full recipient,
// the subject and the text with its code: never log a row or an error of the insert. Owner decision
// O5: a message writes only its notification_log row. The table has no trigger audit_row, so the
// insert is 1 statement with no audit context, and it writes no audit_event row and no audit_change
// row. The table stays append-only. The worker uses the login prb_app, which has INSERT, and
// SELECT of job_id only (R1-113): a query here cannot read another column.
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { Channel } from './recipient.js';

export interface NotificationLogRow {
  jobId: string;
  purpose: string;
  channel: Channel;
  templateCode: string;
  dltTemplateId: string | null;
  recipientMasked: string;
  status: 'sent' | 'failed' | 'expired';
  provider: string;
  providerMessageId: string | null;
  attempts: number;
  errorCode: string | null;
  queuedAt: Date;
  finishedAt: Date;
  subject: string | null; // null for an SMS
  messageText: string | null; // null: the text could not be made or stored
  recipient: string; // normal form
  expiresAt: Date | null; // the end time of an OTP; null for the others
}

export interface NotificationLogStore {
  exists(jobId: string): Promise<boolean>;
  // 1 insert statement. Gives false, with no row, when a row with the job ID exists (SQLSTATE
  // 23505 on notification_log_job_id_key).
  insert(row: NotificationLogRow): Promise<boolean>;
}

const UNIQUE_VIOLATION = '23505';
const JOB_ID_KEY = 'notification_log_job_id_key';

// True when the error is the unique violation of the job ID.
function isDuplicateJob(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? error.code : undefined;
  const constraint = 'constraint' in error ? error.constraint : undefined;
  return code === UNIQUE_VIOLATION && constraint === JOB_ID_KEY;
}

export function createNotificationLogStore(db: Kysely<unknown>): NotificationLogStore {
  return {
    async exists(jobId) {
      const result = await sql`select 1 from public.notification_log
        where job_id = ${jobId}::uuid`.execute(db);
      return result.rows.length > 0;
    },

    async insert(row) {
      try {
        await sql`insert into public.notification_log (job_id, purpose, channel, template_code,
            dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts,
            error_code, queued_at, finished_at, subject, message_text, recipient, expires_at)
          values (${row.jobId}::uuid, ${row.purpose}, ${row.channel}, ${row.templateCode},
            ${row.dltTemplateId}, ${row.recipientMasked}, ${row.status}, ${row.provider},
            ${row.providerMessageId}, ${row.attempts}, ${row.errorCode},
            ${row.queuedAt}::timestamptz, ${row.finishedAt}::timestamptz,
            ${row.subject}, ${row.messageText}, ${row.recipient}, ${row.expiresAt}::timestamptz)`.execute(
          db,
        );
        return true;
      } catch (error) {
        if (isDuplicateJob(error)) return false;
        throw error;
      }
    },
  };
}
