// The rows of notification_log for the tests of the message search (R1-114). A row is written with
// the superuser, so a test can also make a row that the worker does not make. Synthetic data only.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { maskRecipient } from '../../src/index.js';

export interface SavedRow {
  purpose: string;
  channel: 'sms' | 'email';
  templateCode: string;
  dltTemplateId: string | null;
  recipientMasked: string;
  status: 'sent' | 'failed' | 'expired';
  provider: string;
  providerMessageId: string | null;
  errorCode: string | null;
  queuedAt: Date;
  finishedAt: Date;
  subject: string | null;
  messageText: string | null;
  recipient: string | null;
  expiresAt: Date | null;
}

const SMS = {
  channel: 'sms',
  templateCode: 'otp_registration_sms',
  dltTemplateId: '1234567890123456789',
  subject: null,
} as const;
const EMAIL = {
  channel: 'email',
  templateCode: 'application_complete_email_en',
  dltTemplateId: null,
  subject: 'Application complete',
} as const;

// A row to the recipient: an SMS for a mobile number, else an e-mail, with the changes of the test.
export function savedRow(recipient: string, at: Date, change: Partial<SavedRow> = {}): SavedRow {
  const kind = recipient.includes('@') ? EMAIL : SMS;
  return {
    ...kind,
    purpose: 'registration',
    recipientMasked: maskRecipient(kind.channel, recipient),
    status: 'sent',
    provider: 'fake',
    providerMessageId: 'fake-1',
    errorCode: null,
    queuedAt: at,
    finishedAt: new Date(at.getTime() + 1000),
    messageText: 'A text with no code.',
    recipient,
    expiresAt: null,
    ...change,
  };
}

// Gives the ID of the new row.
export async function insertRow(client: pg.Client, row: SavedRow): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into public.notification_log (job_id, purpose, channel, template_code, dlt_template_id,
       recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at,
       finished_at, subject, message_text, recipient, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, $12, $13, $14, $15, $16)
     returning id::text as id`,
    [
      randomUUID(),
      row.purpose,
      row.channel,
      row.templateCode,
      row.dltTemplateId,
      row.recipientMasked,
      row.status,
      row.provider,
      row.providerMessageId,
      row.errorCode,
      row.queuedAt,
      row.finishedAt,
      row.subject,
      row.messageText,
      row.recipient,
      row.expiresAt,
    ],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('no row');
  return id;
}
