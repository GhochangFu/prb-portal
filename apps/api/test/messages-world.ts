// The saved messages of the tests of the message page (R1-114): the rows of the test-case file and
// the call of the route. The rows are written with the superuser, as the worker wrote them. This
// file is test support (no test). Synthetic data only.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { expect } from 'vitest';
import { seedSummary, type SummarySeed } from './applications-world.js';
import {
  KPSI,
  atSeconds,
  iso,
  type ContactAdminWorld,
  type StaffApiApp,
} from './contact-request-admin-world.js';

export const MESSAGES = '/admin/v1/messages/search';
export const APP1 = 'KS26000001';
export const M1 = '9876500001';
export const MAIL1 = 'a1@example.test';
export const M2 = '9876500002';
// The code of S1 and its text.
export const CODE = '482915';
export const S1_TEXT = `Dear User, Your OTP for mobile verification is ${CODE}. WBPRBR`;
export const N1_SUBJECT = 'Application complete';
export const N1_TEXT = 'Your application for Sub-Inspector is complete.';

export interface MessageRow {
  recipient: string;
  masked: string;
  template: string;
  queuedAt: string; // ISO
  subject: string | null;
  text: string | null;
  expiresAt: string | null;
}

// S1: a live OTP (to T0 + 300 s). N1: an e-mail with no code, 60 s older.
export const S1: MessageRow = {
  recipient: M1,
  masked: '98******01',
  template: 'otp_registration_sms',
  queuedAt: iso(-300),
  subject: null,
  text: S1_TEXT,
  expiresAt: iso(300),
};
export const N1: MessageRow = {
  recipient: MAIL1,
  masked: 'a1***@example.test',
  template: 'application_complete_email_en',
  queuedAt: iso(-360),
  subject: N1_SUBJECT,
  text: N1_TEXT,
  expiresAt: null,
};
// A message to A2.
export const OTHER: MessageRow = {
  ...N1,
  recipient: M2,
  masked: '98******02',
  subject: null,
  text: 'A message to another person.',
  queuedAt: iso(-10),
};

// Gives the IDs of the new rows.
export function saveMessages(w: ContactAdminWorld, ...rows: MessageRow[]): Promise<string[]> {
  return w.central(async (c) => {
    const ids: string[] = [];
    for (const row of rows) {
      const sms = !row.recipient.includes('@');
      const result = await c.query<{ id: string }>(
        'insert into public.notification_log (job_id, purpose, channel, template_code, dlt_template_id, recipient_masked, status, provider, provider_message_id, attempts, error_code, queued_at, finished_at, subject, message_text, recipient, expires_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, null, $10, $10, $11, $12, $13, $14) returning id::text as id',
        [
          randomUUID(),
          'registration',
          sms ? 'sms' : 'email',
          row.template,
          sms ? '1234567890123456789' : null,
          row.masked,
          'sent',
          'fake',
          'fake-1',
          row.queuedAt,
          row.subject,
          row.text,
          row.recipient,
          row.expiresAt,
        ],
      );
      ids.push(result.rows[0]?.id ?? '');
    }
    return ids;
  });
}

// No message (the world keeps the rows of the earlier tests of the file), and the clock at T0.
export async function clearMessages(w: ContactAdminWorld): Promise<void> {
  atSeconds(w, 0);
  await w.pg.guardOff('prb_central', (c) => c.query('delete from public.notification_log'));
}

export function search(
  m: StaffApiApp,
  cookie: string | undefined,
  body: unknown,
  options: { query?: string; origin?: string } = {},
): Promise<request.Response> {
  return m.send('post', `${MESSAGES}${options.query ?? ''}`, {
    body,
    ...(cookie === undefined ? {} : { cookie }),
    ...(options.origin === undefined ? {} : { origin: options.origin }),
  });
}

export interface Answer {
  kind: string;
  applicationFound: boolean | null;
  more: boolean;
  items: Record<string, unknown>[];
}

// The body of an answer with 200.
export async function found(
  m: StaffApiApp,
  cookie: string,
  kind: string,
  value: string,
): Promise<Answer> {
  const res = await search(m, cookie, { kind, value });
  expect(res.status, res.text).toBe(200);
  return res.body as Answer;
}

export const idsOf = (answer: Answer): unknown[] => answer.items.map((item) => item.id);

// A submitted application of the candidate (a deleted row has no candidate).
export function application(
  candidateId: string | null,
  change: Partial<SummarySeed> = {},
): SummarySeed {
  return {
    driveCode: KPSI,
    applicationId: 1,
    candidateId,
    applicationNo: APP1,
    state: 'submitted',
    paymentState: 'not_required',
    changedAt: iso(-3600),
    ...change,
  };
}

export interface Base {
  m: StaffApiApp;
  a1: string; // the ID of A1
  a2: string;
  pa1: string; // the session cookie of PA1
  pa1Id: string;
  s1: string; // the ID of S1
  n1: string;
}

// A1 with the application KS26000001, A2, the messages S1, N1 and OTHER, and PA1 with a session.
export async function given(w: ContactAdminWorld): Promise<Base> {
  await clearMessages(w);
  const a1 = await w.candidate('A1');
  const a2 = await w.candidate('A2');
  await seedSummary(w, [application(a1.id)]);
  const [s1 = '', n1 = ''] = await saveMessages(w, S1, N1, OTHER);
  const m = await w.admin();
  const { seeded, cookie } = await w.signedIn(m, 'PA1');
  return { m, a1: a1.id, a2: a2.id, pa1: cookie, pa1Id: seeded.account.id, s1, n1 };
}

// The new audit events of fn.
export async function eventsAfter(
  w: ContactAdminWorld,
  fn: () => Promise<unknown>,
): Promise<Record<string, unknown>[]> {
  const before = (await w.auditEvents()).length;
  await fn();
  return (await w.auditEvents()).slice(before);
}
