// The account after the completion of a contact change request (R1-105): the log-in limits, the
// password reset with the new number, and the reset token of a person who holds the old number.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { RESET_COMPLETE, RESET_OTP, RESET_VERIFY } from './account-flows.js';
import {
  ACC,
  ACCOUNT,
  CODE_PATTERN,
  P1,
  P3,
  P4,
  expectError,
  sessionTokenOf,
  SESSION_COOKIE,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import {
  A1,
  N1,
  PERSON_1,
  at,
  clockOf,
  openFor,
  postComplete,
  seedA1,
  sendCodes,
  useContactRequestWorld,
} from './contact-request-world.js';
import { expectEqualAnswers, expectWrong401, loginFrom } from './login-lock-world.js';
import { jar, lock, resetOn } from './login-trust-world.js';

const world = useContactRequestWorld();

// No account has this number.
const FREE_MOBILE = '9876500099';
const IP_RESET = '203.0.113.60';
const IP_LOGIN = '203.0.113.61';
const UNLOCK = 'account.login_unlock';

// Many wrong log-ins with no bot check.
function noBotCheck(w: AccountWorld): void {
  w.configure({ BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' });
}

// The mobile number of the account of the session of the log-in.
async function mobileOfLogin(c: ApiApp, res: request.Response): Promise<unknown> {
  expect(res.status, res.text).toBe(200);
  const cookie = `${SESSION_COOKIE}=${sessionTokenOf(res)}`;
  const account = await c.send('get', ACCOUNT, { cookie });
  expect(account.status).toBe(200);
  return (account.body as { mobile: unknown }).mobile;
}

describe('the account after a completed contact change request', () => {
  it('TC-R1-105-47 the password reset with the new number clears the locks of the account, and the old number is a number with no account', async () => {
    const w = world();
    noBotCheck(w);
    const a1 = await seedA1(w);
    await openFor(w, a1, 'mobile');
    await w.startW();
    const c = await w.c();
    const { registrationNo } = PERSON_1;

    // The 20 wrong log-ins of each text also lock the account.
    for (const [index, login] of [A1.mobile, N1, registrationNo, FREE_MOBILE].entries()) {
      await lock(c, w, login, { at: clockOf(0), first: 1 + index * 20 });
    }
    for (const login of [A1.mobile, N1, registrationNo]) {
      const refused = await loginFrom(c, login, P1, IP_LOGIN);
      expectError(refused, 429, 'too_many_requests');
    }

    at(w, 5);
    const sent = await sendCodes(w, c, PERSON_1);
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    // The completion does not clear a lock (the reset does).
    expectError(await loginFrom(c, N1, P1, IP_LOGIN), 429, 'too_many_requests');
    expect(await w.auditEvents(UNLOCK)).toEqual([]);

    at(w, 10);
    const answers = await resetOn(c, w, jar(), N1, N1, P3, IP_RESET);
    expect(answers[2]?.status, answers[2]?.text).toBe(204);
    const rows = await w.auditEvents(UNLOCK);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      object_type: 'candidate_account',
      object_id: a1.id,
      new_value: { by: 'password_reset' },
    });

    at(w, 11);
    expect(await mobileOfLogin(c, await loginFrom(c, N1, P3, IP_LOGIN))).toBe(N1);
    expect(await mobileOfLogin(c, await loginFrom(c, registrationNo, P3, IP_LOGIN))).toBe(N1);

    // The lock of the old number stays, as the lock of a number with no account.
    const locked = await loginFrom(c, A1.mobile, P3, IP_LOGIN);
    expectError(locked, 429, 'too_many_requests');
    expectEqualAnswers(locked, await loginFrom(c, FREE_MOBILE, P3, IP_LOGIN));

    at(w, 3600);
    for (const password of [P3, P1]) {
      const old = await loginFrom(c, A1.mobile, password, IP_LOGIN);
      expectWrong401(old);
      expectEqualAnswers(old, await loginFrom(c, FREE_MOBILE, password, IP_LOGIN));
    }
  });

  it('TC-R1-105-48 the old number gives no reset, also with a token of before, and the reset with the registration number sends the code to the new number', async () => {
    const w = world();
    noBotCheck(w);
    const a1 = await seedA1(w);
    await openFor(w, a1, 'mobile');
    await w.startW();
    const c = await w.c();
    const { registrationNo } = PERSON_1;
    const post = (path: string, body: unknown): Promise<request.Response> =>
      c.send('post', path, { body, ip: IP_RESET });

    // The holder of the old number gets a verification token before the change.
    expect((await post(RESET_OTP, { login: A1.mobile })).status).toBe(202);
    await w.idle();
    expect(w.fs.sent.map((m) => m.to)).toEqual([`+91${A1.mobile}`]);
    const code = CODE_PATTERN.exec(w.fs.sent[0]?.text ?? '')?.[1] ?? '';
    const verified = await post(RESET_VERIFY, {
      login: A1.mobile,
      dateOfBirth: A1.dateOfBirth,
      code,
    });
    expect(verified.status, verified.text).toBe(200);
    const { verificationToken } = verified.body as { verificationToken: string };

    const sent = await sendCodes(w, c, PERSON_1);
    expect((await postComplete(c, PERSON_1, sent)).status).toBe(204);
    await w.idle();

    // The old password stays valid until the reset.
    expect((await loginFrom(c, registrationNo, P1, IP_LOGIN)).status).toBe(200);

    for (const login of [A1.mobile, registrationNo, N1]) {
      const body = { login, dateOfBirth: A1.dateOfBirth, verificationToken, newPassword: P4 };
      expectError(await post(RESET_COMPLETE, body), 422, 'verification_invalid');
    }

    at(w, 120);
    const jobs = await w.jobPayloads();
    const old = await post(RESET_OTP, { login: A1.mobile });
    expect(old.status).toBe(202);
    expect(old.text).toBe(ACC);
    await w.idle();
    expect(await w.jobPayloads()).toHaveLength(jobs.length);

    const before = w.fs.sent.length;
    const mails = w.fe.sent.length;
    const answers = await resetOn(c, w, jar(), registrationNo, N1, P3, IP_RESET);
    expect(answers[2]?.status, answers[2]?.text).toBe(204);
    await w.idle();
    const messages = w.fs.sent.slice(before);
    expect(messages.length).toBeGreaterThan(0);
    expect(new Set(messages.map((m) => m.to))).toEqual(new Set([`+91${N1}`]));
    for (const mail of w.fe.sent.slice(mails)) expect(mail.text).not.toMatch(CODE_PATTERN);

    expectWrong401(await loginFrom(c, registrationNo, P1, IP_LOGIN));
    expect((await loginFrom(c, registrationNo, P3, IP_LOGIN)).status).toBe(200);
  });
});
