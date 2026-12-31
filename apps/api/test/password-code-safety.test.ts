// R1-122: the notices after a password change and after a password reset of a candidate go by SMS
// and by e-mail. The answer of the reset does not show the limit of the day.
import { describe, expect, it, vi } from 'vitest';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { PASSWORD_DLT_ID } from './account-flows.js';
import {
  A1,
  ACC,
  P1,
  P2,
  P3,
  SESSION,
  SESSION_COOKIE,
  eventsOf,
  expectError,
  expectNoSecret,
  sessionTokenOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';

const world = useAccountWorld();

const PASSWORD = '/candidate/v1/account/password';
const RESET_OTP = '/candidate/v1/password-reset/otp';
const RESET_COMPLETE = '/candidate/v1/password-reset/complete';

// The contacts of A1.
const MOBILE = '9876500001';
const EMAIL = 'ananya@example.test';
const REGISTRATION_NO = 'WBPRB26R0000001';

const SMS_JOB = [
  'account_password_changed_sms',
  'sms',
  MOBILE,
  { registrationNumber: REGISTRATION_NO },
];
const EMAIL_JOB = ['account_security_notice_email', 'email', EMAIL, {}];

const FLOWS = ['change', 'reset'] as const;
type Flow = (typeof FLOWS)[number];

// The steps before the request of a flow. The result sends the request with the new password P3.
async function prepare(w: AccountWorld, app: ApiApp, flow: Flow) {
  if (flow === 'change') {
    const cookie = await w.login(app, MOBILE, P1);
    const body = { currentPassword: P1, newPassword: P3 };
    return () => app.send('put', PASSWORD, { body, cookie });
  }
  const verificationToken = await w.tok('password_reset', 'sms', MOBILE, { direct: true });
  const body = {
    login: MOBILE,
    dateOfBirth: A1.dateOfBirth,
    verificationToken,
    newPassword: P3,
  };
  return () => app.send('post', RESET_COMPLETE, { body });
}

// The notice jobs (each job that is not a code), the SMS first.
async function noticeJobs(w: AccountWorld): Promise<unknown[]> {
  return (await w.jobPayloads())
    .filter((job) => !job.templateCode.startsWith('otp_'))
    .sort((a, b) => a.templateCode.localeCompare(b.templateCode))
    .map((job) => [job.templateCode, job.channel, job.recipient, job.variables]);
}

async function removeEmail(w: AccountWorld, id: string): Promise<void> {
  await w.central((client) =>
    client.query("update public.candidate_account set email = '' where id = $1", [id]),
  );
}

// The 2 messages that went out: 1 password SMS and 1 e-mail with no personal value.
function expectMessages(w: AccountWorld): void {
  const sms = w.fs.sent.filter((message) => message.dltTemplateId === PASSWORD_DLT_ID);
  expect(sms.map((message) => message.to)).toEqual([`+91${MOBILE}`]);
  expect(w.fe.sent).toHaveLength(1);
  const [mail] = w.fe.sent;
  expect(mail?.to).toBe(EMAIL);
  expect(mail?.text).toContain('password');
  expect(mail?.text).toContain('contact the WBPRB helpdesk');
  expectNoSecret(`${String(mail?.subject)}\n${String(mail?.text)}`, [
    P1,
    P3,
    MOBILE,
    REGISTRATION_NO,
  ]);
}

describe('the notices of a new password', () => {
  it('TC-R1-122-01 a password change sends 1 SMS and 1 e-mail, and a refused change sends nothing', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const send = await prepare(w, c, 'change');

    const done = await send();
    expect(done.status).toBe(204);
    await w.idle();
    expect(await noticeJobs(w)).toEqual([SMS_JOB, EMAIL_JOB]);
    expectMessages(w);

    const refused = await c.send('put', PASSWORD, {
      body: { currentPassword: P2, newPassword: P1 },
      cookie: `${SESSION_COOKIE}=${sessionTokenOf(done)}`,
    });
    expectError(refused, 422, 'current_password_wrong');
    await w.idle();
    expect(await noticeJobs(w)).toHaveLength(2);
    expectNoSecret(c.logs.text, [EMAIL, MOBILE]);
  });

  it('TC-R1-122-02 a password reset sends 1 SMS and 1 e-mail, and a refused reset sends nothing', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const send = await prepare(w, c, 'reset');
    // The code goes only to the mobile number.
    await w.idle();
    expect(w.fe.sent).toEqual([]);

    expect((await send()).status).toBe(204);
    await w.idle();
    expect(await noticeJobs(w)).toEqual([SMS_JOB, EMAIL_JOB]);
    expectMessages(w);

    expectError(await send(), 422, 'verification_invalid');
    await w.idle();
    expect(await noticeJobs(w)).toHaveLength(2);
    expectNoSecret(c.logs.text, [EMAIL, MOBILE]);
  });

  it.each(FLOWS)(
    'TC-R1-122-03 (%s) an account with no e-mail address gets only the SMS, and no error line',
    async (flow) => {
      const w = world();
      const a1 = await w.seedA1();
      await removeEmail(w, a1.id);
      const c = await w.c();
      const send = await prepare(w, c, flow);

      expect((await send()).status).toBe(204);
      expect(await noticeJobs(w)).toEqual([SMS_JOB]);
      expect(eventsOf(c, 'notice_enqueue_failed')).toEqual([]);
    },
  );

  it.each(FLOWS)(
    'TC-R1-122-04 (%s) a queue error does not fail the answer, and gives 1 log line for each notice',
    async (flow) => {
      const w = world();
      await w.seedA1();
      const c = await w.c();
      const send = await prepare(w, c, flow);
      const { notifier } = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
      vi.spyOn(notifier, 'enqueue').mockRejectedValue(new Error(`no ${MOBILE} ${EMAIL}`));

      expect((await send()).status).toBe(204);
      const login = await c.send('post', SESSION, { body: { login: MOBILE, password: P3 } });
      expect(login.status).toBe(200);
      const lines = eventsOf(c, 'notice_enqueue_failed');
      expect(lines.map((line) => [line.templateCode, line.channel])).toEqual([
        ['account_password_changed_sms', 'sms'],
        ['account_security_notice_email', 'email'],
      ]);
      expectNoSecret(c.logs.text, [MOBILE, EMAIL]);
    },
  );
});

describe('the limit of the codes of 1 day', () => {
  it('TC-R1-122-09 the answer of the reset is the same above the limit, and no message goes out', async () => {
    const w = world();
    w.configure({ OTP_RECIPIENT_DAY_LIMIT: '1' });
    await w.seedA1();
    const c = await w.c();
    const logins = [MOBILE, REGISTRATION_NO, '9876500009', 'WBPRB26R0009999'];
    for (const [index, login] of [...logins, ...logins].entries()) {
      w.at(index * 60);
      const res = await c.send('post', RESET_OTP, { body: { login } });
      expect(res.status, login).toBe(202);
      expect(res.text, login).toBe(ACC);
      expect(res.headers['retry-after'], login).toBeUndefined();
    }
    // 2 logins are the account A1: only the first request sent a code.
    expect((await w.jobPayloads()).map((job) => job.recipient)).toEqual([MOBILE]);
    // 3 more requests for A1, and 1 more for each of the 2 other logins.
    expect(eventsOf(c, 'password_reset_limited')).toHaveLength(5);
  });

  it('TC-R1-122-15 the contact change names the limit of the day', async () => {
    const w = world();
    w.configure({ OTP_RECIPIENT_DAY_LIMIT: '1' });
    await w.seedA1();
    const c = await w.c();
    const cookie = await w.login(c, MOBILE, P1);
    const body = { channel: 'sms', target: 'old', newValue: '9876500003' };
    const ask = () => c.send('post', '/candidate/v1/account/contact-change/otp', { body, cookie });
    expect((await ask()).status).toBe(202);
    w.at(61);
    const refused = await ask();
    expectError(refused, 429, 'daily_limit_reached');
    // The next Indian day starts 30600 s after the start of the test clock.
    expect(refused.headers['retry-after']).toBe(String(30_600 - 61));
  });
});
