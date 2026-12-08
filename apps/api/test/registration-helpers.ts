// The helpers of the registration tests (R1-06): the routes, a draft from step 1, the e-mail step
// (step 2), the complete (step 3), and the draft in Redis. The tokens come from the OTP service of
// the world (`direct`): the helpers change no counter of the bot check of O.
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
