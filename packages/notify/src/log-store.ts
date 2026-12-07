// The store of the table notification_log in prb_central (design 14, 18). Only this package uses
// the table. A row holds the masked recipient, never a text, a code or a full recipient (lead
// change L1: no recipient hash). Each insert runs in withAudit: 1 audit_event row and, from the
// trigger, 1 audit_change row in the same transaction.
import { withAudit } from '@prb/audit';
import type { AuditContext } from '@prb/audit';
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
}

export interface NotificationLogStore {
  exists(jobId: string): Promise<boolean>;
  // 1 transaction of withAudit. Gives false, with no row and no audit row, when a row with the
  // job ID exists (SQLSTATE 23505 on notification_log_job_id_key).
  insert(row: NotificationLogRow): Promise<boolean>;
}

const UNIQUE_VIOLATION = '23505';
const JOB_ID_KEY = 'notification_log_job_id_key';

function auditContext(jobId: string): AuditContext {
  return {
    actorId: 'notification-send',
    actorRole: 'system',
    action: 'notification.send',
    objectType: 'notification',
    objectId: jobId,
    ip: null,
  };
}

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
        await withAudit(
          db,
          auditContext(row.jobId),
          async (trx) => {
            await sql`insert into public.notification_log (job_id, purpose, channel,
                template_code, dlt_template_id, recipient_masked, status, provider,
                provider_message_id, attempts, error_code, queued_at, finished_at)
              values (${row.jobId}::uuid, ${row.purpose}, ${row.channel}, ${row.templateCode},
                ${row.dltTemplateId}, ${row.recipientMasked}, ${row.status}, ${row.provider},
                ${row.providerMessageId}, ${row.attempts}, ${row.errorCode},
                ${row.queuedAt}::timestamptz, ${row.finishedAt}::timestamptz)`.execute(trx);
          },
          {
            newValue: () => ({
              status: row.status,
              channel: row.channel,
              templateCode: row.templateCode,
              attempts: row.attempts,
            }),
          },
        );
        return true;
      } catch (error) {
        if (isDuplicateJob(error)) return false;
        throw error;
      }
    },
  };
}
