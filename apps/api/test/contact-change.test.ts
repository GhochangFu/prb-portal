// The change of the mobile number or the e-mail address of a candidate with a session (R1-06,
// design 7 and 16, owner answers Q5 and Q9): POST /candidate/v1/account/contact-change/otp,
// /contact-change/verify and /contact-change. The routes need the session cookie and the Origin of
// the portal. The old value always comes from the account of the session, never from the body. A
// change needs a used token for the old value and a used token for the new value. A taken new
// value gives 409 account_exists only after the 2 tokens are used. A change of the mobile number
// ends the other sessions and gives the current session a new token; a change of the e-mail
// address ends no session.
import type { Channel } from '@prb/notify';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { UUID_V4, expectNotInText } from './helpers.js';
import {
  ACC,
  ACCOUNT,
  IPA,
  IPC,
  OTP_REQUEST,
  P1,
  P2,
  SESSION,
  T0,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  randomToken,
  sessionCookiesOf,
  sessionTokenOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  SESSION_COOKIE,
} from './account-world.js';
import type { AccountRuntime } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { CODE_PATTERN, contactToken, sendOf } from './account-flows.js';

const world = useAccountWorld();

const CONTACT_OTP = '/candidate/v1/account/contact-change/otp';
const CONTACT_VERIFY = '/candidate/v1/account/contact-change/verify';
const CONTACT_CHANGE = '/candidate/v1/account/contact-change';
const CONTACT_OTP_DLT_ID = '1207166005457296983';
const SECURITY_DLT_ID = '1007000000000000015';
const SECURITY_SUBJECT = 'WBPRB: your account was changed';
const SECURITY_EMAIL_TEXT =
  'Your WBPRB password or contact details were changed. If you did not do this, contact the WBPRB helpdesk.';
// The approved text WBPRB_ACC_ALERT (R1-110) of a change that is done.
const ALERT_DONE =
  'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB';
// The resend cooldown of a recipient is 60 s: each OTP request of a test is 61 s after the last.
const STEP_SECONDS = 61;

type Target = 'old' | 'new';

// The clock of a test: each call moves it STEP_SECONDS forward from `start` seconds after T0.
function ticker(w: AccountWorld, start = 0): () => void {
  let seconds = start;
  return () => {
    seconds += STEP_SECONDS;
    w.at(seconds);
  };
}

// The code of the newest OTP message to the address after the first `before` messages.
function codeAfter(w: AccountWorld, channel: Channel, address: string, before: number): string {
  const sent: { to: string; text: string }[] = channel === 'sms' ? w.fs.sent : w.fe.sent;
  const message = sent
    .slice(before)
    .filter((m) => m.to === address)
    .at(-1);
  const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
  if (code === undefined) throw new Error('no OTP message for the recipient');
  return code;
}

// The template codes of the SMS jobs to the number. The 5 OTP codes have 1 DLT template ID.
async function codesTo(w: AccountWorld, mobile: string): Promise<string[]> {
  return (await w.jobPayloads())
    .filter((p) => p.channel === 'sms' && p.recipient === mobile)
    .map((p) => p.templateCode);
}

// The codes of all OTP messages of the test.
function sentCodes(w: AccountWorld): string[] {
  return [...w.fs.sent, ...w.fe.sent]
    .map((m) => CODE_PATTERN.exec(m.text)?.[1])
    .filter((code) => code !== undefined);
}

function otpOf(
  c: ApiApp,
  cookie: string | undefined,
  body: Record<string, unknown>,
): Promise<request.Response> {
  return c.send('post', CONTACT_OTP, { body, ...(cookie === undefined ? {} : { cookie }) });
}

function changeOf(
  c: ApiApp,
  cookie: string,
  body: Record<string, unknown>,
): Promise<request.Response> {
  return c.send('post', CONTACT_CHANGE, { body, cookie });
}

// The token of a Cookie header text __Host-prb_session=<token>.
function tokenOfCookie(cookie: string): string {
  return cookie.slice(`${SESSION_COOKIE}=`.length);
}

// Uses a contact_change token with the OTP service on the same Redis: true when it was still valid.
function consume(
  w: AccountWorld,
  channel: Channel,
  recipient: string,
  token: string,
): Promise<boolean> {
  return w.otpService().consumeVerification({
    purpose: 'contact_change',
    channel,
    recipient,
    token,
  });
}

// The rows of the accounts, ordered by the registration number.
async function accountRows(w: AccountWorld): Promise<Record<string, unknown>[]> {
  return w.central(async (client) => {
    const result = await client.query<Record<string, unknown>>(
      'select id::text as id, registration_no, name, mobile, email, password_hash, updated_at from public.candidate_account order by registration_no',
    );
    return result.rows;
  });
}

// The count of accounts with the mobile number or the e-mail address.
async function countWith(w: AccountWorld, value: string): Promise<number | undefined> {
  return w.central(async (client) => {
    const result = await client.query<{ n: number }>(
      'select count(*)::int as n from public.candidate_account where mobile = $1 or email = $1',
      [value],
    );
    return result.rows[0]?.n;
  });
}

// The Cookie header text of the new session of an answer.
function newCookieOf(res: request.Response): string {
  return `${SESSION_COOKIE}=${sessionTokenOf(res)}`;
}

// The notice jobs (all jobs that are not an OTP): the code, the recipient and the variables, sorted.
async function noticeJobs(w: AccountWorld): Promise<unknown[][]> {
  return (await w.jobPayloads())
    .filter((p) => !p.templateCode.startsWith('otp_'))
    .map((p) => [p.templateCode, p.recipient, p.variables])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

// The notice jobs of a change of the mobile number of A1 to 9876500003 (R1-120).
const MOBILE_NOTICES = [
  ['account_security_notice_email', 'ananya@example.test', {}],
  ['account_security_notice_sms', '9876500001', {}],
  ['account_security_notice_sms', '9876500003', {}],
];

// The body of a change of the mobile number of A1, with its 2 tokens.
async function mobileBody(
  w: AccountWorld,
  c: ApiApp,
  cookie: string,
  newValue: string,
  tick: () => void,
): Promise<Record<string, unknown>> {
  const old = { channel: 'sms', target: 'old', newValue, to: '9876500001' } as const;
  const oldToken = await contactToken(w, sendOf(c), cookie, old, tick);
  const fresh = { channel: 'sms', target: 'new', newValue, to: newValue, oldToken } as const;
  const newToken = await contactToken(w, sendOf(c), cookie, fresh, tick);
  return { channel: 'sms', newValue, oldToken, newToken };
}

describe('the change of the mobile number or the e-mail address', () => {
  it('TC-R1-06-77 the OTP of a contact change needs a session, and the server gives the old value', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);

    // (a) Target old: the message goes to the mobile number of the account.
    const old = await otpOf(c, k1, { channel: 'sms', target: 'old', newValue: '9876500003' });
    expect(old.status).toBe(202);
    expect(old.text).toBe(ACC);
    await w.idle();
    expect(w.fs.sent.map((m) => [m.to, m.dltTemplateId])).toEqual([
      ['+919876500001', CONTACT_OTP_DLT_ID],
    ]);
    expect(await codesTo(w, '9876500001')).toEqual(['otp_contact_change_sms']);

    // (b) Target new, with the token of the code of (a) (owner answer Q18): the message goes to
    // the new value. The cooldown is for each recipient, so the new recipient has none.
    const verified = await c.send('post', CONTACT_VERIFY, {
      cookie: k1,
      body: {
        channel: 'sms',
        target: 'old',
        newValue: '9876500003',
        code: codeAfter(w, 'sms', '+919876500001', 0),
      },
    });
    expect(verified.status).toBe(200);
    const gate = (verified.body as { verificationToken: string }).verificationToken;
    const fresh = await otpOf(c, k1, {
      channel: 'sms',
      target: 'new',
      newValue: '9876500003',
      oldToken: gate,
    });
    expect(fresh.status).toBe(202);
    expect(fresh.text).toBe(ACC);
    await w.idle();
    expect(w.fs.sent.slice(1).map((m) => [m.to, m.dltTemplateId])).toEqual([
      ['+919876500003', CONTACT_OTP_DLT_ID],
    ]);
    expect(await codesTo(w, '9876500003')).toEqual(['otp_contact_change_sms']);

    // (c) No cookie: 401.
    const anonymous = await otpOf(c, undefined, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
    });
    expectError(anonymous, 401, 'unauthorized');

    // (d) The extra key oldValue: 400.
    const extra = await otpOf(c, k1, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
      oldValue: '9876500002',
    });
    expectError(extra, 400, 'bad_request');

    // (e) The OTP service O has no public route for the purpose contact_change: 400.
    const o = await w.o();
    const publicRoute = await o.send('post', OTP_REQUEST, {
      body: { purpose: 'contact_change', channel: 'sms', recipient: '9876500003' },
      ip: IPC,
    });
    expectError(publicRoute, 400, 'bad_request');

    // (f) Another Origin on the OTP request and on the verify: 403.
    for (const path of [CONTACT_OTP, CONTACT_VERIFY]) {
      const evil = await c.send('post', path, {
        cookie: k1,
        body: { channel: 'sms', target: 'old', newValue: '9876500003', code: '123456' },
        origin: 'https://evil.example',
      });
      expectError(evil, 403, 'forbidden');
    }

    await w.idle();
    expect(w.fs.sent).toHaveLength(2);
    const codes = sentCodes(w);
    expect(codes).toHaveLength(2);
    const answers = [old, fresh, anonymous, extra, publicRoute].map((res) => res.text).join('\n');
    expectNoSecret(answers, codes);
    expectNoSecret(c.logs.text, [...codes, gate, '9876500001', '9876500003', tokenOfCookie(k1)]);
  });

  it('TC-R1-06-77 a bad or own new value gives 400 before an OTP call, and a wrong code or a cooldown gives 422 or 429', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);

    // A new value that is not a mobile number or an e-mail address, and the own value: 400.
    for (const body of [
      { channel: 'sms', target: 'old', newValue: '12345' },
      { channel: 'email', target: 'new', newValue: 'not an address' },
      { channel: 'sms', target: 'new', newValue: '+91 98765 00001' },
      { channel: 'email', target: 'old', newValue: ' Ananya@Example.TEST ' },
      { channel: 'fax', target: 'old', newValue: '9876500003' },
      { channel: 'sms', target: 'other', newValue: '9876500003' },
      { channel: 'sms', target: 'old', newValue: 'x'.repeat(321) },
    ]) {
      // The target new has a token of the right form: the new value gives the 400.
      const oldToken = body.target === 'new' ? { oldToken: randomToken() } : {};
      expectError(await otpOf(c, k1, { ...body, ...oldToken }), 400, 'bad_request');
      const verify = await c.send('post', CONTACT_VERIFY, {
        cookie: k1,
        body: { ...body, code: '123456' },
      });
      expectError(verify, 400, 'bad_request');
    }
    await w.idle();
    expect(w.fs.sent).toEqual([]);
    expect(w.fe.sent).toEqual([]);

    // A wrong code: 422 otp_invalid. A code of a bad form: 400.
    const requested = await otpOf(c, k1, { channel: 'sms', target: 'old', newValue: '9876500003' });
    expect(requested.text).toBe(ACC);
    await w.idle();
    const code = codeAfter(w, 'sms', '+919876500001', 0);
    const wrong = code === '000000' ? '111111' : '000000';
    const body = { channel: 'sms', target: 'old', newValue: '9876500003' };
    const bad = await c.send('post', CONTACT_VERIFY, {
      cookie: k1,
      body: { ...body, code: wrong },
    });
    expectError(bad, 422, 'otp_invalid');
    const form = await c.send('post', CONTACT_VERIFY, {
      cookie: k1,
      body: { ...body, code: '12' },
    });
    expectError(form, 400, 'bad_request');
    // The code of the old value does not verify the new value.
    const other = await c.send('post', CONTACT_VERIFY, {
      cookie: k1,
      body: { ...body, target: 'new', code },
    });
    expectError(other, 422, 'otp_invalid');

    // A second request in the cooldown of the recipient: 429 with Retry-After.
    const again = await otpOf(c, k1, body);
    expectError(again, 429, 'too_many_requests');
    expect(Number(again.headers['retry-after'])).toBeGreaterThan(0);

    // The tries of the code end after 5 wrong codes: then the right code is refused too.
    for (let i = 0; i < 4; i += 1) {
      const res = await c.send('post', CONTACT_VERIFY, {
        cookie: k1,
        body: { ...body, code: wrong },
      });
      expectError(res, 422, 'otp_invalid');
    }
    const late = await c.send('post', CONTACT_VERIFY, { cookie: k1, body: { ...body, code } });
    expectError(late, 422, 'otp_invalid');

    // No cookie: 401 for the verify too.
    const anonymous = await c.send('post', CONTACT_VERIFY, { body: { ...body, code } });
    expectError(anonymous, 401, 'unauthorized');
    expectNoSecret(c.logs.text, [code, '9876500001', '9876500003']);
  });

  it('TC-R1-06-77 the session of an account that is not there ends, and a Redis error gives 500', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500002', P2);
    const body = { channel: 'sms', target: 'old', newValue: '9876500003' };

    // The cooldown key of the mobile number of A2 becomes a hash: the OTP request fails
    // (WRONGTYPE). The answer is 500 with 1 log line contact_change_failed and no message.
    const recipient = createHmac('sha256', w.env.OTP_HMAC_KEY ?? '')
      .update('recipient:sms:9876500002')
      .digest('hex');
    await w.redis.hset(`otp:cooldown:${recipient}`, 'broken', '1');
    const failed = await otpOf(c, k2, body);
    expectError(failed, 500, 'internal_error');
    const lines = eventsOf(c, 'contact_change_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      errorName: 'ReplyError',
      requestId: failed.headers['x-request-id'],
    });
    expect(lines[0]).not.toHaveProperty('changeCommitted');
    expectNoSecret(c.logs.text, ['WRONGTYPE', '9876500002', tokenOfCookie(k2)]);

    // The row of A1 goes (a test reset, with no trigger): the session of K1 ends, and the answer
    // is 401.
    await w.pg.guardOff('prb_central', (admin) =>
      admin.query('delete from public.candidate_account where id = $1', [a1.id]),
    );
    expect(await w.redis.exists(w.sessionKey(tokenOfCookie(k1)))).toBe(1);
    expectError(await otpOf(c, k1, body), 401, 'unauthorized');
    expect(await w.redis.exists(w.sessionKey(tokenOfCookie(k1)))).toBe(0);
    await w.idle();
    expect(w.fs.sent).toEqual([]);
  });

  it('TC-R1-06-78 a change of mobile number with 2 OTPs', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const to = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'old',
        newValue: '9876500003',
        to: '9876500001',
      },
      tick,
    );
    const tn = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'new',
        newValue: '9876500003',
        to: '9876500003',
        oldToken: to,
      },
      tick,
    );
    const before = await w.auditCounts();
    const seedChanges = (await w.auditChanges('candidate_account')).length;

    const done = await changeOf(c, k1, {
      channel: 'sms',
      newValue: '9876500003',
      oldToken: to,
      newToken: tn,
    });
    expect(done.status).toBe(204);
    expect(done.text).toBe('');
    expect(sessionCookiesOf(done)).toHaveLength(1);
    const next = newCookieOf(done);
    expect(next).not.toBe(k1);
    expect(next).not.toBe(k2);

    // The new cookie gives 200 and the new mobile number; K1 and K2 give 401. The session of K1
    // goes on with the new token.
    const view = await c.send('get', ACCOUNT, { cookie: next });
    expect(view.status).toBe(200);
    expect((view.body as { mobile: string }).mobile).toBe('9876500003');
    for (const cookie of [k1, k2]) {
      expectError(await c.send('get', ACCOUNT, { cookie }), 401, 'unauthorized');
    }

    // 1 audit_event and 1 audit_change UPDATE.
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('account.contact_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'account.contact_change',
      actor_role: 'candidate',
      actor_id: a1.id,
      object_type: 'candidate_account',
      object_id: a1.id,
      old_value: { mobile: '9876500001' },
      new_value: { mobile: '9876500003' },
      ip: IPA,
      device: UA,
      request_id: done.headers['x-request-id'],
    });
    expect(events[0]?.request_id).toMatch(UUID_V4);
    const changes = (await w.auditChanges('candidate_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ operation: 'UPDATE', row_key: { id: a1.id } });

    // A login with the old number gives 401, with the new number 200.
    const oldLogin = await c.send('post', SESSION, { body: { login: '9876500001', password: P1 } });
    expectError(oldLogin, 401, 'unauthorized');
    const newLogin = await c.send('post', SESSION, { body: { login: '9876500003', password: P1 } });
    expect(newLogin.status).toBe(200);

    // The notices to the old and to the new number, and to the e-mail address (R1-120).
    await w.idle();
    const notices = w.fs.sent.filter((m) => m.dltTemplateId === SECURITY_DLT_ID);
    expect(notices.map((m) => m.to).sort()).toEqual(['+919876500001', '+919876500003']);
    const mails = w.fe.sent.filter((m) => m.subject === SECURITY_SUBJECT);
    expect(mails.map((m) => m.to)).toEqual(['ananya@example.test']);

    // 1 log line contact_changed, with no token, code or full mobile number.
    const lines = eventsOf(c, 'contact_changed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: a1.id,
      channel: 'sms',
      ip: IPA,
      requestId: done.headers['x-request-id'],
    });
    expect(eventsOf(c, 'contact_change_failed')).toEqual([]);
    expectNoSecret(`${c.logs.text}\n${w.workerLog.text()}`, [
      to,
      tn,
      tokenOfCookie(next),
      tokenOfCookie(k1),
      tokenOfCookie(k2),
      '9876500001',
      '9876500003',
      ...sentCodes(w),
    ]);
    expectNoSecret(done.text, [to, tn]);
  });

  it('TC-R1-06-79 1 right OTP of 2 is not enough', async () => {
    const w = world();
    // Many tokens for 1 recipient in 1 hour: a higher limit for each recipient.
    w.configure({ OTP_RECIPIENT_LIMIT: '20' });
    await w.seedA1();
    await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500002', P2);
    const tick = ticker(w);
    const oldToken = () =>
      contactToken(
        w,
        sendOf(c),
        k1,
        {
          channel: 'sms',
          target: 'old',
          newValue: '9876500003',
          to: '9876500001',
        },
        tick,
      );
    // The OTP of the new value needs a valid token of the current value (owner answer Q18): a
    // new token of 9876500001 for each, which no change uses.
    const newToken = async () =>
      contactToken(
        w,
        sendOf(c),
        k1,
        {
          channel: 'sms',
          target: 'new',
          newValue: '9876500003',
          to: '9876500003',
          oldToken: await oldToken(),
        },
        tick,
      );
    const body = { channel: 'sms', newValue: '9876500003' };

    const expectUnchanged = async () => {
      const rows = await accountRows(w);
      expect(rows.map((row) => row.mobile)).toEqual(['9876500001', '9876500002']);
      expect(await w.auditEvents('account.contact_change')).toEqual([]);
    };

    // (a) Only newToken and (b) only oldToken: 400.
    const tn = await newToken();
    expectError(await changeOf(c, k1, { ...body, newToken: tn }), 400, 'bad_request');
    await expectUnchanged();
    const to = await oldToken();
    expectError(await changeOf(c, k1, { ...body, oldToken: to }), 400, 'bad_request');
    await expectUnchanged();

    // Each of (c) to (g): 422, and both tokens are used (no token is valid after the request).
    const steps: {
      name: string;
      make: () => Promise<{ old: [string, string]; fresh: [string, string] }>;
    }[] = [
      {
        name: '(c) TN and TN2',
        make: async () => {
          const a = await newToken();
          const b = await newToken();
          return { old: [a, '9876500003'], fresh: [b, '9876500003'] };
        },
      },
      {
        name: '(d) TO and TO2',
        make: async () => {
          const a = await oldToken();
          const b = await oldToken();
          return { old: [a, '9876500001'], fresh: [b, '9876500001'] };
        },
      },
      {
        name: '(e) TX and TN',
        make: async () => {
          const a = await contactToken(
            w,
            sendOf(c),
            k2,
            {
              channel: 'sms',
              target: 'old',
              newValue: '9876500003',
              to: '9876500002',
            },
            tick,
          );
          const b = await newToken();
          return { old: [a, '9876500002'], fresh: [b, '9876500003'] };
        },
      },
      {
        name: '(f) TO and TR',
        make: async () => {
          const a = await oldToken();
          tick();
          const b = await w.tok('registration', 'sms', '9876500003', { direct: true });
          return { old: [a, '9876500001'], fresh: [b, '9876500003'] };
        },
      },
      {
        name: '(g) TN as old and TO as new',
        make: async () => {
          const a = await newToken();
          const b = await oldToken();
          return { old: [a, '9876500003'], fresh: [b, '9876500001'] };
        },
      },
    ];
    for (const step of steps) {
      const { old, fresh } = await step.make();
      const res = await changeOf(c, k1, { ...body, oldToken: old[0], newToken: fresh[0] });
      expect(res.status, step.name).toBe(422);
      expectError(res, 422, 'verification_invalid');
      expect(sessionCookiesOf(res)).toEqual([]);
      await expectUnchanged();
      // The contact_change binding of each token (the registration token of (f) has another
      // purpose, so its contact_change check is false too).
      expect(await consume(w, 'sms', old[1], old[0]), step.name).toBe(false);
      expect(await consume(w, 'sms', fresh[1], fresh[0]), step.name).toBe(false);
    }
    // The registration token of (f) was used too: a new one is needed for its own purpose.
    expect((await c.send('get', ACCOUNT, { cookie: k1 })).status).toBe(200);
    expect(eventsOf(c, 'contact_changed')).toEqual([]);
  });

  it('TC-R1-06-80 a change of e-mail address, and a taken address gives 409 only after the 2 OTPs', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const a2 = await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const oldToken = () =>
      contactToken(
        w,
        sendOf(c),
        k1,
        {
          channel: 'email',
          target: 'old',
          newValue: 'free@example.test',
          to: 'ananya@example.test',
        },
        tick,
      );

    // The OTP requests for a taken and for a free address give the same answer. They need a
    // token of the current address (owner answer Q18).
    const gate = await oldToken();
    tick();
    const taken = await otpOf(c, k1, {
      channel: 'email',
      target: 'new',
      newValue: 'rahaman@example.test',
      oldToken: gate,
    });
    tick();
    const free = await otpOf(c, k1, {
      channel: 'email',
      target: 'new',
      newValue: 'free@example.test',
      oldToken: gate,
    });
    expect(taken.status).toBe(202);
    expect(free.status).toBe(202);
    expect(taken.text).toBe(ACC);
    expect(free.text).toBe(taken.text);
    await w.idle();
    // The full list: the OTP of the current address (the gate, sent and read before the 2 new
    // requests), then 1 OTP for each new address. W can send the 2 new OTPs in either order, so
    // the test matches them by the recipient.
    expect(w.fe.sent).toHaveLength(3);
    expect(w.fe.sent[0]?.to).toBe('ananya@example.test');
    expect(
      w.fe.sent
        .slice(1)
        .map((m) => m.to)
        .sort(),
    ).toEqual(['free@example.test', 'rahaman@example.test']);
    expect(w.fe.sent.every((m) => CODE_PATTERN.test(m.text))).toBe(true);

    // TN1 from the code of the taken address, TO1 for the old address.
    const verified = await c.send('post', CONTACT_VERIFY, {
      cookie: k1,
      body: {
        channel: 'email',
        target: 'new',
        newValue: 'rahaman@example.test',
        code: codeAfter(w, 'email', 'rahaman@example.test', 0),
      },
    });
    expect(verified.status).toBe(200);
    const tn1 = (verified.body as { verificationToken: string }).verificationToken;
    const to1 = await oldToken();
    const rowsBefore = await accountRows(w);
    const before = await w.auditCounts();

    // (a) The address of A2: 409, after the 2 tokens are used.
    const conflict = await changeOf(c, k1, {
      channel: 'email',
      newValue: 'Rahaman@Example.test',
      oldToken: to1,
      newToken: tn1,
    });
    expectError(conflict, 409, 'account_exists');
    expect(await consume(w, 'email', 'ananya@example.test', to1)).toBe(false);
    expect(await consume(w, 'email', 'rahaman@example.test', tn1)).toBe(false);
    expect(await accountRows(w)).toEqual(rowsBefore);
    expect(await w.auditEvents('account.contact_change')).toEqual([]);
    expect(await w.auditCounts()).toEqual(before);
    expectNoSecret(conflict.text, [
      a2.id,
      a2.registrationNo,
      'RAHAMAN',
      '9876500002',
      'rahaman@example.test',
    ]);

    // (b) The own address: 400, and the 2 tokens are not used. TN3 comes from the target old: a
    // token is bound to the purpose and the address, not to the target, so its binding is the
    // binding of a token of the target new for the own address.
    const to2 = await oldToken();
    const tn3 = await oldToken();
    const own = await changeOf(c, k1, {
      channel: 'email',
      newValue: 'ananya@example.test',
      oldToken: to2,
      newToken: tn3,
    });
    expectError(own, 400, 'bad_request');
    expect(await consume(w, 'email', 'ananya@example.test', to2)).toBe(true);
    expect(await consume(w, 'email', 'ananya@example.test', tn3)).toBe(true);
    expect(await w.auditEvents('account.contact_change')).toEqual([]);

    // (c) A free address (new tokens): 204, no session changes.
    const to2b = await oldToken();
    const tn2 = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'email',
        target: 'new',
        newValue: 'Ananya.M@Example.test',
        to: 'ananya.m@example.test',
        oldToken: to2b,
      },
      tick,
    );
    const done = await changeOf(c, k1, {
      channel: 'email',
      newValue: 'Ananya.M@Example.test',
      oldToken: to2b,
      newToken: tn2,
    });
    expect(done.status).toBe(204);
    expect(done.text).toBe('');
    expect(sessionCookiesOf(done)).toEqual([]);
    for (const cookie of [k1, k2]) {
      const view = await c.send('get', ACCOUNT, { cookie });
      expect(view.status).toBe(200);
      expect((view.body as { email: string }).email).toBe('ananya.m@example.test');
    }
    const events = await w.auditEvents('account.contact_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_role: 'candidate',
      actor_id: a1.id,
      object_type: 'candidate_account',
      object_id: a1.id,
      old_value: { email: 'ananya@example.test' },
      new_value: { email: 'ananya.m@example.test' },
    });
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const rows = await accountRows(w);
    expect(rows[1]).toEqual(rowsBefore[1]);

    // The notices: the SMS to the mobile number of A1 and the e-mail to the old address.
    await w.idle();
    const sms = w.fs.sent.filter((m) => m.dltTemplateId === SECURITY_DLT_ID);
    expect(sms.map((m) => m.to)).toEqual(['+919876500001']);
    const mails = w.fe.sent.filter((m) => m.subject === SECURITY_SUBJECT);
    expect(mails.map((m) => m.to)).toEqual(['ananya@example.test']);

    const lines = eventsOf(c, 'contact_changed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ accountId: a1.id, channel: 'email', ip: IPA });
    expectNoSecret(`${c.logs.text}\n${w.workerLog.text()}`, [
      to1,
      tn1,
      gate,
      to2b,
      tn2,
      'ananya@example.test',
      'ananya.m@example.test',
      'rahaman@example.test',
      '9876500001',
      ...sentCodes(w),
    ]);
  });

  it('TC-R1-06-81 the mobile number and the e-mail address are unique, also at the same time', async () => {
    const w = world();
    await w.seedA1();
    await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500002', P2);
    const tick = ticker(w);
    const token = (cookie: string, input: Parameters<typeof contactToken>[3]) =>
      contactToken(w, sendOf(c), cookie, input, tick);
    const answers: request.Response[] = [];

    // (a) The number of A2: 409.
    const aOld = await token(k1, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500002',
      to: '9876500001',
    });
    const aNew = await token(k1, {
      channel: 'sms',
      target: 'new',
      newValue: '9876500002',
      to: '9876500002',
      oldToken: aOld,
    });
    const taken = await changeOf(c, k1, {
      channel: 'sms',
      newValue: '9876500002',
      oldToken: aOld,
      newToken: aNew,
    });
    expectError(taken, 409, 'account_exists');
    answers.push(taken);

    // (b) The own number: 400.
    const bOld = await token(k1, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500002',
      to: '9876500001',
    });
    const bNew = await token(k1, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500002',
      to: '9876500001',
    });
    const own = await changeOf(c, k1, {
      channel: 'sms',
      newValue: '9876500001',
      oldToken: bOld,
      newToken: bNew,
    });
    expectError(own, 400, 'bad_request');
    answers.push(own);
    expect(await w.auditEvents('account.contact_change')).toEqual([]);

    // (c) A1 and A2 change to 9876500003 at the same time: 1 change.
    const c1Old = await token(k1, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
      to: '9876500001',
    });
    const c1New = await token(k1, {
      channel: 'sms',
      target: 'new',
      newValue: '9876500003',
      to: '9876500003',
      oldToken: c1Old,
    });
    const c2Old = await token(k2, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
      to: '9876500002',
    });
    const c2New = await token(k2, {
      channel: 'sms',
      target: 'new',
      newValue: '9876500003',
      to: '9876500003',
      oldToken: c2Old,
    });
    const mobileBody = { channel: 'sms', newValue: '9876500003' };
    const [m1, m2] = await Promise.all([
      changeOf(c, k1, { ...mobileBody, oldToken: c1Old, newToken: c1New }),
      changeOf(c, k2, { ...mobileBody, oldToken: c2Old, newToken: c2New }),
    ]);
    expect([m1.status, m2.status].sort()).toEqual([204, 409]);
    for (const res of [m1, m2]) {
      if (res.status === 409) expectError(res, 409, 'account_exists');
    }
    answers.push(m1, m2);
    expect(await countWith(w, '9876500003')).toBe(1);
    expect(await w.auditEvents('account.contact_change')).toHaveLength(1);
    // The account that changed its number has a new session token.
    const cookie1 = m1.status === 204 ? newCookieOf(m1) : k1;
    const cookie2 = m2.status === 204 ? newCookieOf(m2) : k2;

    // (d) A1 and A2 change the e-mail to new@example.test at the same time: 1 change.
    const d1Old = await token(cookie1, {
      channel: 'email',
      target: 'old',
      newValue: 'new@example.test',
      to: 'ananya@example.test',
    });
    const d1New = await token(cookie1, {
      channel: 'email',
      target: 'new',
      newValue: 'new@example.test',
      to: 'new@example.test',
      oldToken: d1Old,
    });
    const d2Old = await token(cookie2, {
      channel: 'email',
      target: 'old',
      newValue: 'new@example.test',
      to: 'rahaman@example.test',
    });
    const d2New = await token(cookie2, {
      channel: 'email',
      target: 'new',
      newValue: 'NEW@Example.test',
      to: 'new@example.test',
      oldToken: d2Old,
    });
    const [e1, e2] = await Promise.all([
      changeOf(c, cookie1, {
        channel: 'email',
        newValue: 'new@example.test',
        oldToken: d1Old,
        newToken: d1New,
      }),
      changeOf(c, cookie2, {
        channel: 'email',
        newValue: 'NEW@Example.test',
        oldToken: d2Old,
        newToken: d2New,
      }),
    ]);
    expect([e1.status, e2.status].sort()).toEqual([204, 409]);
    for (const res of [e1, e2]) {
      if (res.status === 409) expectError(res, 409, 'account_exists');
    }
    answers.push(e1, e2);
    expect(await countWith(w, 'new@example.test')).toBe(1);
    const events = await w.auditEvents('account.contact_change');
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ new_value: { mobile: '9876500003' } });
    expect(events[1]).toMatchObject({ new_value: { email: 'new@example.test' } });

    // No answer and no log line has a database text.
    const text = `${answers.map((res) => res.text).join('\n')}\n${c.logs.text}`;
    for (const part of ['23505', 'duplicate key', '_key']) expectNotInText(text, part);
  });

  it('TC-R1-06-81 2 changes of 1 account at the same time change 1 time', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const old = (newValue: string) =>
      contactToken(
        w,
        sendOf(c),
        k1,
        {
          channel: 'email',
          target: 'old',
          newValue,
          to: 'ananya@example.test',
        },
        tick,
      );
    const fresh = (newValue: string, oldToken: string) =>
      contactToken(
        w,
        sendOf(c),
        k1,
        {
          channel: 'email',
          target: 'new',
          newValue,
          to: newValue,
          oldToken,
        },
        tick,
      );
    const xOld = await old('x@example.test');
    const xNew = await fresh('x@example.test', xOld);
    const yOld = await old('y@example.test');
    const yNew = await fresh('y@example.test', yOld);

    const [x, y] = await Promise.all([
      changeOf(c, k1, {
        channel: 'email',
        newValue: 'x@example.test',
        oldToken: xOld,
        newToken: xNew,
      }),
      changeOf(c, k1, {
        channel: 'email',
        newValue: 'y@example.test',
        oldToken: yOld,
        newToken: yNew,
      }),
    ]);
    expect([x.status, y.status].sort()).toEqual([204, 422]);
    for (const res of [x, y]) {
      if (res.status === 422) expectError(res, 422, 'verification_invalid');
    }
    const winner = x.status === 204 ? 'x@example.test' : 'y@example.test';
    const rows = await accountRows(w);
    expect(rows.map((row) => row.email)).toEqual([winner]);
    const events = await w.auditEvents('account.contact_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      old_value: { email: 'ananya@example.test' },
      new_value: { email: winner },
    });
  });

  it('TC-R1-06-82 the same change request 2 times changes 1 time', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const to = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'old',
        newValue: '9876500003',
        to: '9876500001',
      },
      tick,
    );
    const tn = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'new',
        newValue: '9876500003',
        to: '9876500003',
        oldToken: to,
      },
      tick,
    );
    const body = { channel: 'sms', newValue: '9876500003', oldToken: to, newToken: tn };

    const first = await changeOf(c, k1, body);
    expect(first.status).toBe(204);
    const next = newCookieOf(first);
    // The second request with the new cookie: the new value is already the value of the
    // account, so the answer is 400 before any OTP call.
    const second = await changeOf(c, next, body);
    expectError(second, 400, 'bad_request');
    expect(sessionCookiesOf(second)).toEqual([]);

    const events = await w.auditEvents('account.contact_change');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ object_id: a1.id });
    expect((await accountRows(w)).map((row) => row.mobile)).toEqual(['9876500003']);
    expect((await c.send('get', ACCOUNT, { cookie: next })).status).toBe(200);
    expect(eventsOf(c, 'contact_changed')).toHaveLength(1);
  });

  it('TC-R1-06-78 (Redis error) after the commit each step runs, and an error gives 500 with changeCommitted', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const to = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'old',
        newValue: '9876500003',
        to: '9876500001',
      },
      tick,
    );
    const tn = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'new',
        newValue: '9876500003',
        to: '9876500003',
        oldToken: to,
      },
      tick,
    );
    // The session set of A1 becomes a text: the rotation and the end of all sessions fail
    // (WRONGTYPE).
    const sessionSet = `sess:acct:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
      .update(`account:${a1.id}`)
      .digest('hex')}`;
    expect(await w.redis.exists(sessionSet)).toBe(1);
    await w.redis.set(sessionSet, 'broken');

    const res = await changeOf(c, k1, {
      channel: 'sms',
      newValue: '9876500003',
      oldToken: to,
      newToken: tn,
    });
    expectError(res, 500, 'internal_error');
    expect(sessionCookiesOf(res)).toEqual([]);
    // The number changed, and the steps after the rotation ran.
    expect((await accountRows(w)).map((row) => row.mobile)).toEqual(['9876500003']);
    expect(await w.auditEvents('account.contact_change')).toHaveLength(1);
    await w.idle();
    const notices = w.fs.sent.filter((m) => m.dltTemplateId === SECURITY_DLT_ID);
    expect(notices.map((m) => m.to).sort()).toEqual(['+919876500001', '+919876500003']);
    const mails = w.fe.sent.filter((m) => m.subject === SECURITY_SUBJECT);
    expect(mails.map((m) => m.to)).toEqual(['ananya@example.test']);
    expect(eventsOf(c, 'contact_changed')).toHaveLength(1);
    const failed = eventsOf(c, 'contact_change_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      changeCommitted: true,
      errorName: 'ReplyError',
      requestId: res.headers['x-request-id'],
    });
    expectNoSecret(c.logs.text, [to, tn, tokenOfCookie(k1), 'WRONGTYPE', '9876500001']);
  });

  it('TC-R1-06-78 the old value comes from the account, and a change needs the Origin of the portal', async () => {
    const w = world();
    await w.seedA1();
    await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const to = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'old',
        newValue: '9876500003',
        to: '9876500001',
      },
      tick,
    );
    const tn = await contactToken(
      w,
      sendOf(c),
      k1,
      {
        channel: 'sms',
        target: 'new',
        newValue: '9876500003',
        to: '9876500003',
        oldToken: to,
      },
      tick,
    );
    const body = { channel: 'sms', newValue: '9876500003', oldToken: to, newToken: tn };
    // Another Origin or no Origin: 403. Extra keys, a missing key, bad tokens: 400.
    const evil = await c.send('post', CONTACT_CHANGE, {
      cookie: k1,
      body,
      origin: 'https://evil.example',
    });
    expectError(evil, 403, 'forbidden');
    expectError(
      await c.send('post', CONTACT_CHANGE, { cookie: k1, body, origin: null }),
      403,
      'forbidden',
    );
    for (const bad of [
      { ...body, oldValue: '9876500002' },
      { ...body, accountId: '00000000-0000-4000-8000-000000000000' },
      { ...body, newValue: '12345' },
      { ...body, channel: 'fax' },
      { ...body, oldToken: '' },
      { ...body, newToken: 'x'.repeat(101) },
      { channel: 'sms', oldToken: to, newToken: tn },
    ]) {
      expectError(await changeOf(c, k1, bad), 400, 'bad_request');
    }
    expectError(await c.send('post', CONTACT_CHANGE, { body }), 401, 'unauthorized');
    // The tokens are still valid: none of these requests used them.
    expect((await accountRows(w)).map((row) => row.mobile)).toEqual(['9876500001', '9876500002']);
    const done = await changeOf(c, k1, body);
    expect(done.status).toBe(204);
    expect((await accountRows(w)).map((row) => row.mobile)).toEqual(['9876500003', '9876500002']);
  });

  it('TC-R1-06-107 the OTP of a new value needs the OTP of the current value first, and 3 new values in 1 IST day', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    let cookie = await w.login(c, '9876500001', P1);
    let tick = ticker(w);
    // The end of the IST day of T0 (15:30 IST): 00:00 IST of 2026-12-09.
    const dayEnd = Date.parse('2026-12-08T18:30:00.000Z');
    const otpHmac = w.env.OTP_HMAC_KEY ?? '';
    const stateKey = (mobile: string) =>
      `otp:state:contact_change:${createHmac('sha256', otpHmac)
        .update(`recipient:sms:${mobile}`)
        .digest('hex')}`;
    const sentTo = (mobile: string) => w.fs.sent.filter((m) => m.to === `+91${mobile}`).length;
    // The results of the log lines contact_change_otp, in the order of the requests.
    const results: string[] = [];
    const oldToken = async (to: string, newValue: string) => {
      const token = await contactToken(
        w,
        sendOf(c),
        cookie,
        {
          channel: 'sms',
          target: 'old',
          newValue,
          to,
        },
        tick,
      );
      results.push('accepted');
      return token;
    };
    const requestNew = (newValue: string, gate?: string) => {
      tick();
      return otpOf(c, cookie, {
        channel: 'sms',
        target: 'new',
        newValue,
        ...(gate === undefined ? {} : { oldToken: gate }),
      });
    };
    // Exactly 1 line contact_change_otp for the answer, with the result.
    const expectLine = (res: request.Response, target: Target, result: string) => {
      results.push(result);
      const lines = eventsOf(c, 'contact_change_otp').filter(
        (line) => line.requestId === res.headers['x-request-id'],
      );
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        accountId: a1.id,
        channel: 'sms',
        target,
        result,
        ip: IPA,
      });
      expect(lines[0]?.requestId).toMatch(UUID_V4);
    };

    // (a) No oldToken: 400 and no line. An oldToken for the target old: 400 and no line.
    const missing = await requestNew('9876500003');
    expectError(missing, 400, 'bad_request');
    const extra = await otpOf(c, cookie, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
      oldToken: randomToken(),
    });
    expectError(extra, 400, 'bad_request');
    expect(eventsOf(c, 'contact_change_otp')).toEqual([]);
    // A wrong oldToken and a used oldToken: 422 verification_invalid.
    const wrong = await requestNew('9876500003', randomToken());
    expectError(wrong, 422, 'verification_invalid');
    expectLine(wrong, 'new', 'old_token_invalid');
    const used = await oldToken('9876500001', '9876500003');
    expect(await consume(w, 'sms', '9876500001', used)).toBe(true);
    const usedRes = await requestNew('9876500003', used);
    expectError(usedRes, 422, 'verification_invalid');
    expectLine(usedRes, 'new', 'old_token_invalid');
    // A token of the new value is not a token of the current value.
    const newBound = await w.tok('registration', 'sms', '9876500003', { direct: true });
    const otherRes = await requestNew('9876500003', newBound);
    expectError(otherRes, 422, 'verification_invalid');
    expectLine(otherRes, 'new', 'old_token_invalid');
    // No OTP state for the new value, and no contact_change message to it.
    expect(await w.redis.exists(stateKey('9876500003'))).toBe(0);
    await w.idle();
    expect(
      (await w.jobPayloads()).filter(
        (p) => p.templateCode === 'otp_contact_change_sms' && p.recipient === '9876500003',
      ),
    ).toEqual([]);

    // (b) A valid oldToken: 3 different new values give 202.
    const gate = await oldToken('9876500001', '9876500003');
    // The R1-05 cooldown of the current value: 429 limited.
    const limited = await otpOf(c, cookie, {
      channel: 'sms',
      target: 'old',
      newValue: '9876500003',
    });
    expectError(limited, 429, 'too_many_requests');
    expectLine(limited, 'old', 'limited');
    for (const value of ['9876500003', '9876500004', '9876500005']) {
      const res = await requestNew(value, gate);
      expect(res.status).toBe(202);
      expect(res.text).toBe(ACC);
      expectLine(res, 'new', 'accepted');
    }
    // The clock of the last value that the set added (the TTL is set at each add).
    const addedAt = w.now().getTime();
    // A repeat of 1 of the 3 values, after the cooldown: 202.
    const repeat = await requestNew('9876500003', gate);
    expect(repeat.status).toBe(202);
    expectLine(repeat, 'new', 'accepted');
    // The 4th different value: 429 with Retry-After to the end of the IST day, and no message.
    const fourth = await requestNew('9876500006', gate);
    expectError(fourth, 429, 'too_many_requests');
    expect(fourth.headers['retry-after']).toBe(
      String(Math.ceil((dayEnd - w.now().getTime()) / 1000)),
    );
    expectLine(fourth, 'new', 'account_limit');
    await w.idle();
    expect(sentTo('9876500006')).toBe(0);
    expect(await w.redis.exists(stateKey('9876500006'))).toBe(0);
    expect(sentTo('9876500004')).toBe(1);
    expect(sentTo('9876500005')).toBe(1);
    // The set of the account: no account ID and no value in the key or the members, and the TTL
    // ends 60 s after the end of the IST day (Redis counts the TTL on its own clock, from the add).
    const keys = await w.keys('contact:*');
    expect(keys).toHaveLength(1);
    const key = keys[0] ?? '';
    const members = await w.redis.smembers(key);
    expect(members).toHaveLength(3);
    expectNoSecret(JSON.stringify([key, members]), [a1.id, '9876500003', '9876500004']);
    const ttl = await w.redis.ttl(key);
    const expected = Math.ceil((dayEnd - addedAt) / 1000) + 60;
    expect(ttl).toBeGreaterThan(expected - 5);
    expect(ttl).toBeLessThanOrEqual(expected);

    // (d) The checks did not use the oldToken: it changes the number with the token of the code
    // of the repeat.
    const verified = await c.send('post', CONTACT_VERIFY, {
      cookie,
      body: {
        channel: 'sms',
        target: 'new',
        newValue: '9876500003',
        code: codeAfter(w, 'sms', '+919876500003', 0),
      },
    });
    expect(verified.status).toBe(200);
    const tn = (verified.body as { verificationToken: string }).verificationToken;
    const done = await changeOf(c, cookie, {
      channel: 'sms',
      newValue: '9876500003',
      oldToken: gate,
      newToken: tn,
    });
    expect(done.status).toBe(204);
    expect((await accountRows(w)).map((row) => row.mobile)).toEqual(['9876500003']);

    // (c) The next IST day (a new login: the session ended), the 4th value gives 202.
    tick = ticker(w, (dayEnd - T0) / 1000 + 1);
    tick();
    cookie = await w.login(c, '9876500003', P1);
    const nextGate = await oldToken('9876500003', '9876500006');
    const nextDay = await requestNew('9876500006', nextGate);
    expect(nextDay.status).toBe(202);
    expect(nextDay.text).toBe(ACC);
    expectLine(nextDay, 'new', 'accepted');
    await w.idle();
    expect(sentTo('9876500006')).toBe(1);

    // (e) 1 line for each request that passed the body and the equal-value checks, and no
    // recipient (not even masked) in a line.
    const lines = eventsOf(c, 'contact_change_otp');
    expect(lines.map((line) => line.result)).toEqual(results);
    for (const line of lines) {
      expect(Object.keys(line).filter((name) => name.startsWith('recipient'))).toEqual([]);
    }
    expect(JSON.stringify(lines)).not.toContain('***');
    expectNoSecret(c.logs.text, [
      '9876500001',
      '9876500003',
      '9876500004',
      '9876500005',
      '9876500006',
      gate,
      nextGate,
      ...sentCodes(w),
    ]);
  });

  it('TC-R1-06-121 a new value that an R1-05 limit refuses takes no place of the IST day', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const cookie = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    // The end of the IST day of T0 (15:30 IST): 00:00 IST of 2026-12-09.
    const dayEnd = Date.parse('2026-12-08T18:30:00.000Z');
    const gate = await contactToken(
      w,
      sendOf(c),
      cookie,
      { channel: 'sms', target: 'old', newValue: '9876500003', to: '9876500001' },
      tick,
    );
    const requestNew = (newValue: string) =>
      otpOf(c, cookie, { channel: 'sms', target: 'new', newValue, oldToken: gate });
    // The result of the 1 log line contact_change_otp of the answer.
    const resultOf = (res: request.Response): unknown => {
      const lines = eventsOf(c, 'contact_change_otp').filter(
        (line) => line.requestId === res.headers['x-request-id'],
      );
      expect(lines).toHaveLength(1);
      return lines[0]?.result;
    };
    // The members of the sets contact:new:* (the new values of the IST day).
    const members = async (): Promise<string[]> => {
      const keys = await w.keys('contact:*');
      return (await Promise.all(keys.map((key) => w.redis.smembers(key)))).flat();
    };

    // (a) The R1-05 cooldown of 9876500009 runs: requestOtp gives limited, and the place that the
    // request took is given back.
    tick();
    const direct = await w.otpService().requestOtp({
      purpose: 'contact_change',
      channel: 'sms',
      recipient: '9876500009',
      ip: IPC,
    });
    expect(direct.status).toBe('accepted');
    const limited = await requestNew('9876500009');
    expectError(limited, 429, 'too_many_requests');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(resultOf(limited)).toBe('limited');
    expect(await members()).toEqual([]);

    // (b) The 3 places of the day stay free: 3 other new values give 202.
    for (const value of ['9876500004', '9876500005', '9876500003']) {
      tick();
      const res = await requestNew(value);
      expect({ status: res.status, text: res.text }).toEqual({ status: 202, text: ACC });
      expect(resultOf(res)).toBe('accepted');
    }
    expect(await members()).toHaveLength(3);

    // (c) 9876500003 again, in its cooldown: limited. A value that an earlier request of the day
    // added stays counted.
    const repeat = await requestNew('9876500003');
    expectError(repeat, 429, 'too_many_requests');
    expect(resultOf(repeat)).toBe('limited');
    expect(await members()).toHaveLength(3);

    // (d) 9876500009 after its cooldown: the 3 places of the day are taken.
    tick();
    const fourth = await requestNew('9876500009');
    expectError(fourth, 429, 'too_many_requests');
    expect(fourth.headers['retry-after']).toBe(
      String(Math.ceil((dayEnd - w.now().getTime()) / 1000)),
    );
    expect(resultOf(fourth)).toBe('account_limit');
    await w.idle();
    expect(w.fs.sent.filter((m) => m.to === '+919876500009')).toHaveLength(1);
  });

  it('TC-R1-06-121 (e) an error of the enqueue gives 500, and the place of the day is given back', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const cookie = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const gate = await contactToken(
      w,
      sendOf(c),
      cookie,
      { channel: 'sms', target: 'old', newValue: '9876500003', to: '9876500001' },
      tick,
    );
    const requestNew = (newValue: string) =>
      otpOf(c, cookie, { channel: 'sms', target: 'new', newValue, oldToken: gate });
    const members = async (): Promise<string[]> => {
      const keys = await w.keys('contact:*');
      return (await Promise.all(keys.map((key) => w.redis.smembers(key)))).flat();
    };
    // The enqueue of the notifier of C throws 1 time.
    const { notifier } = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
    const enqueue = notifier.enqueue.bind(notifier);
    let failures = 0;
    notifier.enqueue = (...args: Parameters<typeof enqueue>) => {
      if (failures > 0) return enqueue(...args);
      failures += 1;
      return Promise.reject(new Error('enqueue failed'));
    };

    tick();
    const failed = await requestNew('9876500004');
    expect(failures).toBe(1);
    expectError(failed, 500, 'internal_error');
    const lines = eventsOf(c, 'contact_change_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      errorName: 'Error',
      requestId: failed.headers['x-request-id'],
    });
    expect(await members()).toEqual([]);

    // The 3 places of the day stayed free.
    for (const value of ['9876500005', '9876500006', '9876500003']) {
      tick();
      const res = await requestNew(value);
      expect({ status: res.status, text: res.text }).toEqual({ status: 202, text: ACC });
    }
    expect(await members()).toHaveLength(3);
    await w.idle();
    expect(w.fs.sent.filter((m) => m.to === '+919876500004')).toEqual([]);
    expectNoSecret(c.logs.text, [gate, tokenOfCookie(cookie)]);
  });

  it('TC-R1-06-121 (f) an error of the release in the branch limited still gives 429', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const cookie = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const gate = await contactToken(
      w,
      sendOf(c),
      cookie,
      { channel: 'sms', target: 'old', newValue: '9876500003', to: '9876500001' },
      tick,
    );
    const members = async (): Promise<string[]> => {
      const keys = await w.keys('contact:*');
      return (await Promise.all(keys.map((key) => w.redis.smembers(key)))).flat();
    };
    // The release of the place that contactValues.take of C gives throws 1 time.
    const { contactValues } = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
    const take = contactValues.take.bind(contactValues);
    let failures = 0;
    contactValues.take = async (...args: Parameters<typeof take>) => {
      const place = await take(...args);
      if (!place.allowed) return place;
      return {
        allowed: true,
        release: () => {
          if (failures > 0) return place.release();
          failures += 1;
          return Promise.reject(new Error('release failed'));
        },
      };
    };

    // The R1-05 cooldown of 9876500009 runs: requestOtp gives limited.
    tick();
    const direct = await w.otpService().requestOtp({
      purpose: 'contact_change',
      channel: 'sms',
      recipient: '9876500009',
      ip: IPC,
    });
    expect(direct.status).toBe('accepted');
    const limited = await otpOf(c, cookie, {
      channel: 'sms',
      target: 'new',
      newValue: '9876500009',
      oldToken: gate,
    });
    expect(failures).toBe(1);
    expectError(limited, 429, 'too_many_requests');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    const lines = eventsOf(c, 'contact_change_otp').filter(
      (line) => line.requestId === limited.headers['x-request-id'],
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.result).toBe('limited');
    expect(eventsOf(c, 'contact_change_failed')).toEqual([]);
    // The release threw: the place stays used until the end of the IST day.
    expect(await members()).toHaveLength(1);
    expectNoSecret(c.logs.text, [gate, tokenOfCookie(cookie)]);
  });

  it('TC-R1-110-98 a contact change keeps the security notice', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const tick = ticker(w);
    // The 2 tokens and the change. Gives the answer.
    const changeTo = async (
      cookie: string,
      channel: Channel,
      oldValue: string,
      newValue: string,
    ): Promise<request.Response> => {
      const old = { channel, target: 'old', newValue, to: oldValue } as const;
      const oldToken = await contactToken(w, sendOf(c), cookie, old, tick);
      const fresh = { channel, target: 'new', newValue, to: newValue, oldToken } as const;
      const newToken = await contactToken(w, sendOf(c), cookie, fresh, tick);
      return changeOf(c, cookie, { channel, newValue, oldToken, newToken });
    };

    const k1 = await w.login(c, '9876500001', P1);
    const mobile = await changeTo(k1, 'sms', '9876500001', '9876500003');
    expect(mobile.status).toBe(204);
    expect(await noticeJobs(w)).toEqual(MOBILE_NOTICES);

    const k2 = newCookieOf(mobile);
    const email = await changeTo(k2, 'email', 'ananya@example.test', 'ananya.m@example.test');
    expect(email.status).toBe(204);
    expect(await noticeJobs(w)).toEqual([
      ['account_security_notice_email', 'ananya@example.test', {}],
      ['account_security_notice_email', 'ananya@example.test', {}],
      ['account_security_notice_sms', '9876500001', {}],
      ['account_security_notice_sms', '9876500003', {}],
      ['account_security_notice_sms', '9876500003', {}],
    ]);

    // The text has no old and no new value.
    await w.idle();
    const texts = w.fs.sent.filter((m) => m.dltTemplateId === SECURITY_DLT_ID).map((m) => m.text);
    expect(texts).toEqual([ALERT_DONE, ALERT_DONE, ALERT_DONE]);
  });

  it('TC-R1-120-01 a change of the mobile number also sends 1 e-mail to the address of the account', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const body = await mobileBody(w, c, k1, '9876500003', ticker(w));

    expect((await changeOf(c, k1, body)).status).toBe(204);
    expect(await noticeJobs(w)).toEqual(MOBILE_NOTICES);
    expect(await w.auditEvents('account.contact_change')).toHaveLength(1);

    // The e-mail that goes out: the present text, with no old and no new number.
    await w.idle();
    const mails = w.fe.sent.map((m) => ({ to: m.to, subject: m.subject, text: m.text }));
    expect(mails).toEqual([
      { to: 'ananya@example.test', subject: SECURITY_SUBJECT, text: SECURITY_EMAIL_TEXT },
    ]);
    expectNoSecret(`${c.logs.text}\n${w.workerLog.text()}`, [
      'ananya@example.test',
      '9876500001',
      '9876500003',
    ]);
  });

  it('TC-R1-120-02 an account with no e-mail address gets the 2 SMS only, and no error line', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.central((client) =>
      client.query("update public.candidate_account set email = '' where id = $1", [a1.id]),
    );
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const body = await mobileBody(w, c, k1, '9876500003', ticker(w));

    expect((await changeOf(c, k1, body)).status).toBe(204);
    expect(await noticeJobs(w)).toEqual([
      ['account_security_notice_sms', '9876500001', {}],
      ['account_security_notice_sms', '9876500003', {}],
    ]);
    expect(eventsOf(c, 'notice_enqueue_failed')).toEqual([]);
  });

  it('TC-R1-120-03 a refused change of the mobile number sends no notice', async () => {
    const w = world();
    await w.seedA1();
    await w.seedA2();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const tick = ticker(w);
    const expectNothing = async (): Promise<void> => {
      expect(await noticeJobs(w)).toEqual([]);
      expect(await w.auditEvents('account.contact_change')).toEqual([]);
    };

    // (a) A wrong new token.
    const wrong = await mobileBody(w, c, k1, '9876500003', tick);
    expectError(
      await changeOf(c, k1, { ...wrong, newToken: randomToken() }),
      422,
      'verification_invalid',
    );
    await expectNothing();

    // (b) The number of A2, with 2 right tokens.
    const taken = await mobileBody(w, c, k1, '9876500002', tick);
    expectError(await changeOf(c, k1, taken), 409, 'account_exists');
    await expectNothing();

    // (c) The own number.
    const own = { ...taken, newValue: '9876500001' };
    expectError(await changeOf(c, k1, own), 400, 'bad_request');
    await expectNothing();
  });

  it('TC-R1-120-04 a queue error does not fail the change, and gives 1 log line for each of the 3 notices', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const body = await mobileBody(w, c, k1, '9876500003', ticker(w));
    const { notifier } = c.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
    vi.spyOn(notifier, 'enqueue').mockRejectedValue(
      new Error('no 9876500001 9876500003 ananya@example.test'),
    );

    expect((await changeOf(c, k1, body)).status).toBe(204);
    expect((await accountRows(w)).map((row) => row.mobile)).toEqual(['9876500003']);
    const lines = eventsOf(c, 'notice_enqueue_failed');
    expect(lines.map((line) => [line.templateCode, line.channel]).sort()).toEqual([
      ['account_security_notice_email', 'email'],
      ['account_security_notice_sms', 'sms'],
      ['account_security_notice_sms', 'sms'],
    ]);
    expectNoSecret(c.logs.text, ['9876500001', '9876500003', 'ananya@example.test']);
  });

  it('TC-R1-120-05 the same change request again sends no more notices', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const body = await mobileBody(w, c, k1, '9876500003', ticker(w));
    const first = await changeOf(c, k1, body);
    expect(first.status).toBe(204);

    expectError(await changeOf(c, newCookieOf(first), body), 400, 'bad_request');
    expect(await noticeJobs(w)).toEqual(MOBILE_NOTICES);
  });
});
