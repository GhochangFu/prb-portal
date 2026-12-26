// The saved messages of the tests of the page Messages (R1-114). The rows are written with the
// superuser, as the worker wrote them. Test support (no test). Synthetic data only.
import { randomUUID } from 'node:crypto';
import { contactWorld, T0 } from './contact-world';
import type { World } from './world';

export const MOBILE = '9876500001';
export const EMAIL = 'a1@example.test';
export const APPLICATION_NO = 'KS26000001';
export const LIVE_CODE = '482915';
export const ENDED_CODE = '610437';
export const LIVE_TEXT = `Dear User, Your OTP for mobile verification is ${LIVE_CODE}. WBPRBR`;
export const ENDED_TEXT = `Dear User, Your OTP for mobile verification is ${ENDED_CODE}. WBPRBR`;
export const MAIL_SUBJECT = 'Application complete';
export const MAIL_TEXT =
  'Dear ANANYA MONDAL,\nYour application KS26000001 for Sub-Inspector is complete.';

export interface MessageSeed {
  channel: 'sms' | 'email';
  template: string;
  seconds: number; // the time of the message after T0
  text: string | null;
  subject?: string;
  expiresIn?: number; // seconds after T0
  status?: 'sent' | 'failed';
  errorCode?: string;
}

// A live code, a code that ended, and an e-mail with no code.
export const LIVE: MessageSeed = {
  channel: 'sms',
  template: 'otp_registration_sms',
  seconds: -300,
  text: LIVE_TEXT,
  expiresIn: 300,
};
export const ENDED: MessageSeed = {
  ...LIVE,
  seconds: -3600,
  text: ENDED_TEXT,
  expiresIn: -3000,
};
export const MAIL: MessageSeed = {
  channel: 'email',
  template: 'application_complete_email_en',
  seconds: -600,
  subject: MAIL_SUBJECT,
  text: MAIL_TEXT,
};

const at = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();

export interface MessageE2e {
  /** No message, no candidate and the clock at T0. */
  reset(): Promise<void>;
  /** A1 with the application KS26000001. */
  candidate(): Promise<void>;
  /** The messages to A1. */
  save(...rows: MessageSeed[]): Promise<void>;
  /** `count` messages to the mobile number, 1 minute between 2 messages. */
  many(mobile: string, count: number): Promise<void>;
}

export function messageWorld(world: World): MessageE2e {
  const contact = contactWorld(world);
  return {
    async reset() {
      await contact.reset();
      await world.central(async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query('delete from public.notification_log');
      });
    },
    async candidate() {
      const ids = await contact.accounts();
      await contact.application(ids.A1);
    },
    save: (...rows) =>
      world.central(async (c) => {
        await c.query('set session_replication_role = replica');
        for (const row of rows) {
          const sms = row.channel === 'sms';
          await c.query(
            'insert into public.notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at, subject, message_text, recipient, expires_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, $11, $12, $13, $14, $15)',
            [
              randomUUID(),
              'registration',
              row.channel,
              row.template,
              sms ? '1234567890123456789' : null,
              sms ? '98******01' : 'a1***@example.test',
              row.status ?? 'sent',
              'fake',
              row.errorCode === undefined ? 'fake-7f3a2c91' : null,
              row.errorCode ?? null,
              at(row.seconds),
              row.subject ?? null,
              row.text,
              sms ? MOBILE : EMAIL,
              row.expiresIn === undefined ? null : at(row.expiresIn),
            ],
          );
        }
      }),
    many: (mobile, count) =>
      world.central(async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query(
          "insert into public.notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at, subject, message_text, recipient, expires_at) select gen_random_uuid(), 'registration', 'sms', 'application_complete_sms_en', '1234567890123456789', '98******02', 'sent', 'fake', 'fake-' || n, 1, null, $1::timestamptz - n * interval '1 minute', $1::timestamptz - n * interval '1 minute', null, 'Message number ' || n, $2, null from generate_series(1, $3::int) as n",
          [at(0), mobile, count],
        );
      }),
  };
}
