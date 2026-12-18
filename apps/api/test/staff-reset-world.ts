// The helpers of the staff password reset tests (R1-45): the 3 reset routes (RQ, RV, RC of the
// test-case file), the body ACC, the recorder notifier (JOBS), the code of the last reset job of an
// e-mail (codeOf), the full reset of an account (resetTo) and the new accounts PD1, PB1 and PF1
// (planner decision P6: SEEDS of staff-world.ts does not change). It adds to staff-world.ts.
import type { EnqueueInput, Notifier } from '@prb/notify';
import { testPassword } from '@prb/testing';
import type request from 'supertest';
import { expect } from 'vitest';
import {
  IPA,
  Q8,
  Q9,
  setCookiesOf,
  type ApiApp,
  type SendOptions,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';

export const RESET_OTP = '/admin/v1/password-reset/otp';
export const RESET_VERIFY = '/admin/v1/password-reset/verify';
export const RESET_COMPLETE = '/admin/v1/password-reset/complete';
export const RESET_TEMPLATE = 'otp_staff_password_reset_email';

// The body of ACC.
export const ACC_BODY = { status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 };

// N1 and N2: 2 new valid staff passwords (new for each test process).
export const N1 = testPassword('staff');
export const N2 = testPassword('staff');

// The options of RQ, RV and RC: the options of send but the body.
export type ResetSendOptions = Omit<SendOptions, 'body'>;

// RQ(e) of the test-case file.
export function RQ(
  m: Pick<ApiApp, 'send'>,
  email: unknown,
  options: ResetSendOptions = {},
): Promise<request.Response> {
  return m.send('post', RESET_OTP, { body: { email }, ip: IPA, ...options });
}

// RV(e, c) of the test-case file.
export function RV(
  m: Pick<ApiApp, 'send'>,
  email: string,
  code: string,
  options: ResetSendOptions = {},
): Promise<request.Response> {
  return m.send('post', RESET_VERIFY, { body: { email, code }, ip: IPA, ...options });
}

// RC(e, t, p) of the test-case file.
export function RC(
  m: Pick<ApiApp, 'send'>,
  email: string,
  verificationToken: string,
  newPassword: string,
  options: ResetSendOptions = {},
): Promise<request.Response> {
  return m.send('post', RESET_COMPLETE, {
    body: { email, verificationToken, newPassword },
    ip: IPA,
    ...options,
  });
}

// ACC: 202 with the body ACC and no Set-Cookie.
export function expectAcc(res: request.Response): void {
  expect(res.status).toBe(202);
  expect(res.body).toStrictEqual(ACC_BODY);
  expect(setCookiesOf(res)).toEqual([]);
}

// JOBS: a recorder of the jobs that the notifier of the app gets (the option notifier of w.m()).
// Each job also goes to the real notifier (the queue of the test Redis).
export interface Jobs {
  list: EnqueueInput[];
  notifier: (inner: Notifier) => Notifier;
  // The jobs of the reset template.
  resets(): EnqueueInput[];
}

export function recordJobs(): Jobs {
  const list: EnqueueInput[] = [];
  return {
    list,
    notifier: (inner) => ({
      enqueue(input) {
        list.push(input);
        return inner.enqueue(input);
      },
    }),
    resets: () => list.filter((job) => job.templateCode === RESET_TEMPLATE),
  };
}

// codeOf(e): the code of the last job of the reset template to e.
export function codeOf(jobs: Jobs, email: string): string {
  const job = jobs
    .resets()
    .filter((entry) => entry.recipient === email)
    .at(-1);
  const code = job?.variables.code;
  if (code === undefined) throw new Error('no reset job for the e-mail');
  return code;
}

// A 6-digit code that is not the code.
export function otherCode(code: string): string {
  return code === '000000' ? '000001' : '000000';
}

// An app of the admin group with the recorder of the jobs.
export async function resetApp(
  w: StaffWorld,
  options: Omit<NonNullable<Parameters<StaffWorld['m']>[0]>, 'notifier'> = {},
): Promise<{ m: ApiApp; jobs: Jobs }> {
  const jobs = recordJobs();
  const m = await w.m({ ...options, notifier: jobs.notifier });
  return { m, jobs };
}

// The token of RQ, then RV with codeOf. Expects ACC and 200.
export async function tokenFor(
  m: ApiApp,
  jobs: Jobs,
  email: string,
  options: ResetSendOptions = {},
): Promise<string> {
  expectAcc(await RQ(m, email, options));
  const res = await RV(m, email, codeOf(jobs, email), options);
  expect(res.status).toBe(200);
  return (res.body as { verificationToken: string }).verificationToken;
}

// "Reset X to p": RQ, RV, then RC. Gives the answer of RC.
export async function resetTo(
  m: ApiApp,
  jobs: Jobs,
  email: string,
  password: string,
  options: ResetSendOptions = {},
): Promise<request.Response> {
  const token = await tokenFor(m, jobs, email, options);
  return RC(m, email, token, password, options);
}

export type ResetSeedName = 'PD1' | 'PB1' | 'PF1';

// The new accounts of the test-case file (Conventions).
export function seedReset(w: StaffWorld, name: ResetSeedName): Promise<Seeded> {
  switch (name) {
    case 'PD1':
      return w.seedAccount({
        email: 'pd1@prb.example.test',
        name: 'PARTHA DEY',
        role: 'prb_user',
        password: Q8,
        enrolled: true,
        status: 'disabled',
      });
    case 'PB1':
      return w.seedAccount({
        email: 'pb1@prb.example.test',
        name: 'রিনা দাস',
        role: 'prb_user',
        password: Q9,
        enrolled: true,
      });
    case 'PF1':
      return w.seedAccount({
        email: 'pf1@prb.example.test',
        name: 'PRIYA FOUZDAR',
        role: 'prb_user',
        enrolled: true,
        mustChange: true,
      });
  }
}

// The keys of the reset (the 2 limit sets) and of the OTP service (state, cooldown, counters and
// tokens). The test removes them to start a path again (TC-R1-45-12).
export async function clearResetKeys(w: StaffWorld): Promise<void> {
  const keys = [...(await w.redis.keys('staff:reset:*')), ...(await w.redis.keys('otp:*'))];
  if (keys.length > 0) await w.redis.del(...keys);
}
