// The helpers of the registration tests (R1-06): the routes, a draft from step 1, the e-mail step
// (step 2), the complete (step 3), the draft in Redis, the account rows and the notices. The tokens
// come from the OTP service of the world (`direct`): the helpers change no counter of the bot check
// of O.
import { createHmac } from 'node:crypto';
import type request from 'supertest';
import { expect } from 'vitest';
import type { AccountWorld, ApiApp } from './account-world.js';

export const REG_START = '/candidate/v1/registration/start';
export const REG_EMAIL = '/candidate/v1/registration/email';
export const REG_COMPLETE = '/candidate/v1/registration/complete';

// The identity data of TC-R1-06-13.
export const ANANYA = { name: 'Ananya Mondal', dateOfBirth: '2003-08-14', mobile: '9876500003' };

// The form of a registrationId: 32 random bytes as base64url.
export const REGISTRATION_ID = /^[A-Za-z0-9_-]{43}$/;

export interface DraftValue {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email?: string;
  expiresAt: number;
}

export interface DraftInput {
  name?: string;
  dateOfBirth?: string;
  mobile?: string;
  ip?: string;
}

// Step 1: a token for the mobile number, then POST /registration/start. Expects 201 and gives the
// registrationId.
export async function startDraft(
  w: AccountWorld,
  app: ApiApp,
  input: DraftInput = {},
): Promise<string> {
  const mobile = input.mobile ?? ANANYA.mobile;
  const verificationToken = await w.tok('registration', 'sms', mobile, { direct: true });
  const res = await app.send('post', REG_START, {
    body: {
      name: input.name ?? ANANYA.name,
      dateOfBirth: input.dateOfBirth ?? ANANYA.dateOfBirth,
      mobile,
      verificationToken,
    },
    ...(input.ip === undefined ? {} : { ip: input.ip }),
  });
  expect(res.status).toBe(201);
  const { registrationId } = res.body as { registrationId: string };
  expect(registrationId).toMatch(REGISTRATION_ID);
  return registrationId;
}

// Step 2: a token for the e-mail address, then POST /registration/email. Expects 204.
export async function emailStep(
  w: AccountWorld,
  app: ApiApp,
  registrationId: string,
  email: string,
): Promise<void> {
  const verificationToken = await w.tok('registration', 'email', email, { direct: true });
  const res = await app.send('post', REG_EMAIL, {
    body: { registrationId, email, verificationToken },
  });
  expect(res.status).toBe(204);
}

// Steps 1 and 2: a draft with the e-mail step done. When no address is given, the address is
// m<mobile>@example.test (the conventions of the test-case file). Gives the registrationId.
export async function readyDraft(
  w: AccountWorld,
  app: ApiApp,
  input: DraftInput & { email?: string } = {},
): Promise<string> {
  const registrationId = await startDraft(w, app, input);
  const mobile = input.mobile ?? ANANYA.mobile;
  await emailStep(w, app, registrationId, input.email ?? `m${mobile}@example.test`);
  return registrationId;
}

// Step 3: POST /registration/complete. Gives the answer.
export function completeDraft(
  app: ApiApp,
  registrationId: string,
  password: string,
  options: { ip?: string } = {},
): Promise<request.Response> {
  return app.send('post', REG_COMPLETE, {
    body: { registrationId, password },
    ...(options.ip === undefined ? {} : { ip: options.ip }),
  });
}

// The keys of the drafts in Redis.
export function draftKeys(w: AccountWorld): Promise<string[]> {
  return w.keys('reg:draft:*');
}

// The value of the only draft in Redis.
export async function onlyDraft(w: AccountWorld): Promise<DraftValue> {
  const keys = await draftKeys(w);
  expect(keys).toHaveLength(1);
  const value = await w.redis.get(keys[0] ?? '');
  if (value === null) throw new Error('no draft');
  return JSON.parse(value) as DraftValue;
}

// The draft of a registrationId in Redis, or undefined. The key is the keyed hash of the ID.
export async function draftOf(
  w: AccountWorld,
  registrationId: string,
): Promise<DraftValue | undefined> {
  const hash = createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
    .update(`registration:${registrationId}`)
    .digest('hex');
  const value = await w.redis.get(`reg:draft:${hash}`);
  return value === null ? undefined : (JSON.parse(value) as DraftValue);
}

export interface AccountRow {
  id: string;
  registrationNo: string;
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  passwordHash: string;
  updatedAt: string;
}

// The candidate accounts, ordered by the registration number.
export async function accountRows(w: AccountWorld): Promise<AccountRow[]> {
  return w.central(async (c) => {
    const result = await c.query<AccountRow>(
      'select id::text as "id", registration_no as "registrationNo", name, to_char(date_of_birth, \'YYYY-MM-DD\') as "dateOfBirth", mobile, email, password_hash as "passwordHash", updated_at::text as "updatedAt" from public.candidate_account order by registration_no',
    );
    return result.rows;
  });
}

// The number of candidate accounts.
export async function accountCount(w: AccountWorld): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      'select count(*)::int as n from public.candidate_account',
    );
    return result.rows[0]?.n ?? -1;
  });
}

// The answer text without the request ID, to compare 2 error answers.
export function withoutRequestId(res: request.Response): string {
  return res.text.replace(/"requestId":"[^"]*"/, '');
}

// The DLT template ID of the SMS with the registration number, and the subject of the e-mail with
// the registration number (TC-R1-06-29).
export const REGISTERED_DLT_ID = '1007000000000000014';
export const REGISTERED_SUBJECT = 'WBPRB: your registration number';

// The messages with the registration number that the worker sent.
export function registeredNotices(w: AccountWorld): {
  sms: { to: string; text: string; dltTemplateId: string }[];
  email: { to: string; subject: string; text: string }[];
} {
  return {
    sms: w.fs.sent.filter((m) => m.dltTemplateId === REGISTERED_DLT_ID),
    email: w.fe.sent.filter((m) => m.subject === REGISTERED_SUBJECT),
  };
}
