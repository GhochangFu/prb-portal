// The password reset with an OTP (R1-06, design 16 "The password reset uses OTP", owner answers Q5,
// Q9 and Q12): the OTP request (with the bot check), the verify and the complete. The login text is
// the mobile number or the registration number; the OTP goes only to the mobile number of the
// account. No answer shows whether an account exists. The complete changes the hash 1 time for 1
// token, writes the audit rows, ends all sessions, removes the lock and sends the password notice.
import { createHmac } from 'node:crypto';
import { DEVICE_COOKIE, solveChallenge } from '@prb/bot-check';
import { verifyPassword } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
  A1,
  A2,
  ACC,
  ACCOUNT,
  IPA,
  IPB,
  OTP_REQUEST,
  P1,
  P2,
  P3,
  P4,
  SESSION,
  UA,
  eventsOf,
  expectError,
  expectNoSecret,
  randomToken,
  records,
  sessionCookiesOf,
  sessionKeys,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { CODE_PATTERN, OTP_DLT_ID, PASSWORD_DLT_ID } from './account-flows.js';
import { runtimeOf } from './login-lock-world.js';
import { withoutRequestId } from './registration-helpers.js';

const world = useAccountWorld();

const RESET_OTP = '/candidate/v1/password-reset/otp';
const RESET_VERIFY = '/candidate/v1/password-reset/verify';
const RESET_COMPLETE = '/candidate/v1/password-reset/complete';
const CHALLENGE = '/candidate/v1/bot-check/challenge';

// The free limits of the bot check (owner answer Q4). The difficulty stays at the 8 bits of the
// test settings: a solve in the test process at 18 bits blocks the event loop of the apps for
// seconds on a busy CI runner. TC-R1-06-30 pins the default of 18 bits.
const BOT_CHECK_DEFAULTS = {
  BOT_CHECK_IP_FREE: '10',
  BOT_CHECK_DEVICE_FREE: '5',
};
const REDACTED_CHANGED = { redacted: true, changed: true };
const A1_TO = '+919876500001';
// The approved text WBPRB_newpwd (R1-110) for A1. It has no password.
const PWD_TEXT =
  'Your new password for the UID : WBPRB26R0000001 is now active for West Bengal Police Recruitment Board. Thank you.';

function resetOtp(
  app: ApiApp,
  body: Record<string, unknown>,
  ip?: string,
): Promise<request.Response> {
  return app.send('post', RESET_OTP, { body, ...(ip === undefined ? {} : { ip }) });
}

function resetVerify(app: ApiApp, body: Record<string, unknown>): Promise<request.Response> {
  // The date of birth of A1, when the body has no other one (R1-159).
  return app.send('post', RESET_VERIFY, { body: { dateOfBirth: A1.dateOfBirth, ...body } });
}

function complete(
  app: ApiApp,
  login: string,
  verificationToken: string,
  newPassword: string,
  dateOfBirth = A1.dateOfBirth,
): Promise<request.Response> {
  return app.send('post', RESET_COMPLETE, {
    body: { login, dateOfBirth, verificationToken, newPassword },
  });
}

function loginOf(app: ApiApp, login: string, password: string): Promise<request.Response> {
  return app.send('post', SESSION, { body: { login, password } });
}

// The code of the newest OTP message to the recipient after the first `before` SMS messages.
async function codeAfter(w: AccountWorld, before: number, to = A1_TO): Promise<string> {
  await w.idle();
  const message = w.fs.sent
    .slice(before)
    .filter((m) => m.to === to && m.dltTemplateId === OTP_DLT_ID)
    .at(-1);
  const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
  if (code === undefined) throw new Error('no OTP message for the recipient');
  return code;
}

// The headers of an answer without the values that differ for each request: the request ID, the
// Date of the wall clock and the ETag (a hash of the body, which has the request ID).
function headersOf(res: request.Response): Record<string, unknown> {
  const skipped = new Set(['x-request-id', 'date', 'etag']);
  return Object.fromEntries(
    Object.entries(res.headers as Record<string, unknown>).filter(([name]) => !skipped.has(name)),
  );
}

// The stored password hash of the account.
async function storedHash(w: AccountWorld, id: string): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ password_hash: string }>(
      'select password_hash from public.candidate_account where id = $1',
      [id],
    );
    const hash = result.rows[0]?.password_hash;
    if (hash === undefined) throw new Error('no account');
    return hash;
  });
}

// The login limit of the runtime of an app (R1-46).
function loginLimitOf(app: ApiApp) {
  return runtimeOf(app).loginLimit;
}

// The OTP request, the verify and the complete on C for the login. Gives the 3 answers.
async function resetFlow(
  w: AccountWorld,
  app: ApiApp,
  login: string,
  newPassword: string,
): Promise<request.Response[]> {
  const before = w.fs.sent.length;
  const otp = await resetOtp(app, { login });
  expect(otp.status).toBe(202);
  const code = await codeAfter(w, before);
  const verify = await resetVerify(app, { login, code });
  expect(verify.status).toBe(200);
  const { verificationToken } = verify.body as { verificationToken: string };
  const done = await complete(app, login, verificationToken, newPassword);
  return [otp, verify, done];
}

// A password_reset token of A1 from the OTP service of the world (`direct`), with its OTP request
// at the clock `requestAt` and its verify at the clock `verifyAt` (seconds after T0).
async function resetToken(w: AccountWorld, requestAt: number, verifyAt: number): Promise<string> {
  const target = { purpose: 'password_reset', channel: 'sms', recipient: '9876500001' } as const;
  const before = w.fs.sent.length;
  w.at(requestAt);
  const requested = await w.otpService().requestOtp({ ...target, ip: '198.51.100.9' });
  expect(requested.status).toBe('accepted');
  const code = await codeAfter(w, before);
  w.at(verifyAt);
  const verified = await w.otpService().verifyOtp({ ...target, code, ip: '198.51.100.9' });
  if (!('verified' in verified) || !verified.verified) throw new Error('no verify');
  return verified.verificationToken;
}

// A solved challenge of the action, from the challenge route of the app.
async function solutionOf(app: ApiApp, action: string): Promise<Record<string, string>> {
  const res = await app.send('post', CHALLENGE, { body: { action } });
  expect(res.status).toBe(200);
  const { challenge } = res.body as { challenge: string };
  return { challenge, nonce: solveChallenge(challenge) };
}

describe('the password reset', () => {
  it('TC-R1-06-40 a solution does not remove an R1-05 limit, and the reset request has the bot check', async () => {
    const w = world();
    w.configure({ ...BOT_CHECK_DEFAULTS, BOT_CHECK_IP_FREE: '1' });
    await w.seedA1();
    const o = await w.o();
    const c = await w.c();

    // (a) On O from IPA: 6 requests for 1 recipient, 60 s apart, each with a new solution.
    for (let i = 0; i < 6; i += 1) {
      w.at(i * 60);
      const botCheck = await solutionOf(o, 'otp_request');
      const res = await o.send('post', OTP_REQUEST, {
        body: { purpose: 'registration', channel: 'sms', recipient: '9876500003', botCheck },
        ip: IPA,
      });
      if (i < 5) {
        expect(res.status, `request ${String(i + 1)}`).toBe(202);
        expect(res.text).toBe(ACC);
      } else {
        expectError(res, 429, 'too_many_requests');
      }
    }

    // (b) The reset request from IPB: the first is free, the second without botCheck gives 428.
    const first = await resetOtp(c, { login: '9876500001' }, IPB);
    expect(first.status).toBe(202);
    expect(first.text).toBe(ACC);
    const second = await resetOtp(c, { login: '9876500001' }, IPB);
    expectError(second, 428, 'bot_check_required');
    const required = eventsOf(c, 'bot_check_required');
    expect(required).toHaveLength(1);
    expect(required[0]).toMatchObject({ action: 'otp_request', ip: IPB });
  });

  it('TC-R1-06-69 a password reset with an OTP changes the password and writes the audit rows', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    // The audit rows of the seed are before these counts.
    const before = await w.auditCounts();
    const seedChanges = (await w.auditChanges('candidate_account')).length;

    const [otp, verify, done] = await resetFlow(w, c, '9876500001', P3);
    if (otp === undefined || verify === undefined || done === undefined)
      throw new Error('no answers');
    expect(otp.text).toBe(ACC);
    expect(verify.status).toBe(200);
    const verifyBody = verify.body as { verified: boolean; verificationToken: string };
    expect(Object.keys(verifyBody).sort()).toEqual(['verificationToken', 'verified']);
    expect(verifyBody.verified).toBe(true);
    expect(done.status).toBe(204);
    expect(done.text).toBe('');

    // The old password does not log in; the new one does.
    const oldLogin = await loginOf(c, '9876500001', P1);
    expectError(oldLogin, 401, 'unauthorized');
    const newLogin = await loginOf(c, '9876500001', P3);
    expect(newLogin.status).toBe(200);
    expect(sessionCookiesOf(newLogin)).toHaveLength(1);
    expect(await verifyPassword(await storedHash(w, a1.id), P3)).toBe(true);

    // 1 audit_event and 1 audit_change with the marker.
    expect(await w.auditCounts()).toEqual({ event: before.event + 1, change: before.change + 1 });
    const events = await w.auditEvents('account.password_reset');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: 'account.password_reset',
      actor_role: 'anonymous',
      actor_id: null,
      object_type: 'candidate_account',
      object_id: a1.id,
      ip: '203.0.113.7',
      device: UA,
      request_id: done.headers['x-request-id'],
    });
    expect(events[0]?.request_id).toMatch(UUID_V4);
    const changes = (await w.auditChanges('candidate_account')).slice(seedChanges);
    expect(changes).toHaveLength(1);
    const change = changes[0] as {
      operation: string;
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    };
    expect(change.operation).toBe('UPDATE');
    expect(change.old_row.password_hash).toEqual(REDACTED_CHANGED);
    expect(change.new_row.password_hash).toEqual(REDACTED_CHANGED);

    // The password notice to the mobile number of A1.
    await w.idle();
    const notices = w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.to).toBe(A1_TO);

    const lines = eventsOf(c, 'password_reset_completed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: a1.id,
      ip: IPA,
      requestId: done.headers['x-request-id'],
    });

    // No answer, message or log line has the new password; no log line has the token or the
    // full mobile number.
    const answers = [otp, verify, done, oldLogin, newLogin].map((res) => res.text).join('\n');
    const messages = JSON.stringify([w.fs.sent, w.fe.sent, await w.jobPayloads()]);
    expectNoSecret(answers, [P3]);
    expectNoSecret(messages, [P3]);
    expectNoSecret(`${c.logs.text}\n${w.workerLog.text()}`, [
      P3,
      verifyBody.verificationToken,
      '9876500001',
    ]);
    expectNoSecret(JSON.stringify([...events, ...changes]), [P3, verifyBody.verificationToken]);
  });

  it('TC-R1-06-70 a reset request with a registration number, and no answer shows an account', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();

    // (a) The registration number of A1 and (b) one with no account: the same answer.
    const known = await resetOtp(c, { login: 'WBPRB26R0000001' });
    const unknown = await resetOtp(c, { login: 'WBPRB26R0009999' });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.text).toBe(ACC);
    expect(unknown.text).toBe(ACC);
    await w.idle();
    expect(w.fs.sent).toHaveLength(1);
    expect(w.fs.sent[0]?.to).toBe(A1_TO);
    const code = await codeAfter(w, 0);

    // (c) An e-mail address is not a login text: 400, with the same body for each address.
    const states = await w.keys('otp:state:*');
    const ananya = await resetOtp(c, { login: 'ananya@example.test' });
    const free = await resetOtp(c, { login: 'free@example.test' });
    expectError(ananya, 400, 'bad_request');
    expectError(free, 400, 'bad_request');
    expect(withoutRequestId(ananya)).toBe(withoutRequestId(free));
    expect(await w.keys('otp:state:*')).toEqual(states);
    await w.idle();
    expect(w.fs.sent).toHaveLength(1);
    expect(w.fe.sent).toHaveLength(0);

    // The verify of (b) with any code: 422 otp_invalid. The verify of (a) with the code: 200.
    const decoy = await resetVerify(c, { login: 'WBPRB26R0009999', code: '123456' });
    expectError(decoy, 422, 'otp_invalid');
    const right = await resetVerify(c, { login: 'WBPRB26R0000001', code });
    expect(right.status).toBe(200);
    expect((right.body as { verified: boolean }).verified).toBe(true);

    // A second request at the same clock (owner answer Q17): the R1-05 cooldown refuses it, but
    // the answer is the same 202 ACC, with no Retry-After, and no second message goes out.
    const knownAgain = await resetOtp(c, { login: 'WBPRB26R0000001' });
    const unknownAgain = await resetOtp(c, { login: 'WBPRB26R0009999' });
    for (const res of [knownAgain, unknownAgain]) {
      expect(res.status).toBe(202);
      expect(res.text).toBe(ACC);
      expect(res.headers['retry-after']).toBeUndefined();
    }
    await w.idle();
    expect(w.fs.sent).toHaveLength(1);

    // No answer and no log line has a mobile number. The request ID goes out first: a random UUID
    // can hold 10 digits in a row.
    for (const res of [known, unknown, ananya, free, decoy, right, knownAgain, unknownAgain]) {
      expect(withoutRequestId(res)).not.toMatch(/[6-9][0-9]{9}/);
    }
    expect(c.logs.text).not.toContain('9876500001');
  });

  it('TC-R1-06-71 only the reset token of the same account completes, 1 time, before its end', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.seedA2();
    await w.startW();
    const c = await w.c();

    // TR first (the resend cooldown is for all purposes of 1 recipient), then T1 and T1e, both
    // verified at T0, then T2.
    w.at(-120);
    const tr = await w.tok('registration', 'sms', '9876500001', { direct: true });
    const t1 = await resetToken(w, -60, 0);
    const t1e = await resetToken(w, 0, 0);
    const t2 = await w.tok('password_reset', 'sms', '9876500002', { direct: true });
    const original = await storedHash(w, a1.id);
    const login = '9876500001';

    // (a) A registration token, (b) the token of A2: 422 verification_invalid.
    expectError(await complete(c, login, tr, P3), 422, 'verification_invalid');
    expectError(await complete(c, login, t2, P3), 422, 'verification_invalid');
    // (c) T1 is right, so the rules run (checkVerification, then the rules, then
    // consumeVerification): 422 password_personal_data, and T1 is not consumed.
    expectError(await complete(c, login, t1, 'ananyamondal'), 422, 'password_personal_data');
    expect(await storedHash(w, a1.id)).toBe(original);

    // (d) T1 at T0+599: 204.
    w.at(599);
    const done = await complete(c, login, t1, P3);
    expect(done.status).toBe(204);
    const changed = await storedHash(w, a1.id);
    expect(changed).not.toBe(original);
    expect(await verifyPassword(changed, P3)).toBe(true);

    // (e) T1 again, (f) T1e at T0+600: 422 verification_invalid.
    expectError(await complete(c, login, t1, P4), 422, 'verification_invalid');
    w.at(600);
    expectError(await complete(c, login, t1e, P4), 422, 'verification_invalid');

    // (g) No token key: 400.
    const missing = await c.send('post', RESET_COMPLETE, {
      body: { login, dateOfBirth: A1.dateOfBirth, newPassword: P4 },
    });
    expectError(missing, 400, 'bad_request');

    expect(await storedHash(w, a1.id)).toBe(changed);
    expect(await w.auditEvents('account.password_reset')).toHaveLength(1);
  });

  it('TC-R1-06-73 a reset ends all sessions and removes the lock', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const k2 = await w.login(c, '9876500001', P1);
    const k3 = await w.login(c, '9876500001', P1);
    // 5 wrong logins lock A1.
    for (let i = 0; i < 5; i += 1) {
      expectError(await loginOf(c, '9876500001', P2), 401, 'unauthorized');
    }
    expectError(await loginOf(c, '9876500001', P1), 429, 'too_many_requests');

    const [, , done] = await resetFlow(w, c, '9876500001', P3);
    expect(done?.status).toBe(204);

    for (const cookie of [k1, k2, k3]) {
      expectError(await c.send('get', ACCOUNT, { cookie }), 401, 'unauthorized');
    }
    expect(await sessionKeys(w)).toEqual([]);
    const after = await loginOf(c, '9876500001', P3);
    expect(after.status).toBe(200);
    expect(sessionCookiesOf(after)).toHaveLength(1);
    // R1-46: the reset cleared an active delay, so it wrote 1 account.login_unlock.
    const unlocks = await w.auditEvents('account.login_unlock');
    expect(unlocks).toHaveLength(1);
    expect(unlocks[0]?.new_value).toStrictEqual({ by: 'password_reset' });
  });

  it('TC-R1-06-74 2 completes with 1 token at the same time change the password 1 time', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const t1 = await w.tok('password_reset', 'sms', '9876500001', { direct: true });

    const answers = await Promise.all([
      complete(c, '9876500001', t1, P3),
      complete(c, '9876500001', t1, P4),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([204, 422]);
    const refused = answers.find((res) => res.status === 422);
    if (refused === undefined) throw new Error('no 422 answer');
    expectError(refused, 422, 'verification_invalid');
    const winner = answers[0].status === 204 ? P3 : P4;
    const loser = winner === P3 ? P4 : P3;

    // The first request again: 422.
    expectError(await complete(c, '9876500001', t1, P3), 422, 'verification_invalid');

    const hash = await storedHash(w, a1.id);
    expect(await verifyPassword(hash, winner)).toBe(true);
    expect(await verifyPassword(hash, loser)).toBe(false);
    expect(await w.auditEvents('account.password_reset')).toHaveLength(1);
    expect(records(c).filter((line) => line.event === 'password_reset_completed')).toHaveLength(1);
  });

  it('TC-R1-06-73 (Redis error) after the commit each step runs, and an error gives 500 with changeCommitted', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    await w.login(c, '9876500001', P1);
    for (let i = 0; i < 5; i += 1) {
      expectError(await loginOf(c, '9876500001', P2), 401, 'unauthorized');
    }
    // R1-72: the login text and the account.
    expect(await w.keys('login:lim:a:*')).toHaveLength(2);
    const t1 = await w.tok('password_reset', 'sms', '9876500001', { direct: true });
    // The session set of A1 becomes a text: the end of all sessions fails (WRONGTYPE).
    const sessionSet = `sess:acct:${createHmac('sha256', w.env.SESSION_HMAC_KEY ?? '')
      .update(`account:${a1.id}`)
      .digest('hex')}`;
    expect(await w.redis.exists(sessionSet)).toBe(1);
    await w.redis.set(sessionSet, 'broken');

    const res = await complete(c, '9876500001', t1, P3);
    expectError(res, 500, 'internal_error');
    // The password changed, and the steps after the end of the sessions ran.
    expect(await verifyPassword(await storedHash(w, a1.id), P3)).toBe(true);
    expect(await w.auditEvents('account.password_reset')).toHaveLength(1);
    expect(await loginLimitOf(c).state(`account:${a1.id}`)).toStrictEqual({
      lockedSeconds: 0,
      failures: 0,
    });
    expect(await w.auditEvents('account.login_unlock')).toHaveLength(1);
    await w.idle();
    expect(w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID)).toHaveLength(1);
    expect(eventsOf(c, 'password_reset_completed')).toHaveLength(1);
    const failed = eventsOf(c, 'password_reset_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      changeCommitted: true,
      errorName: 'ReplyError',
      requestId: res.headers['x-request-id'],
    });
    expectNoSecret(c.logs.text, [P3, t1, 'WRONGTYPE']);
  });

  it('TC-R1-06-103 the reset request does not show the limits of R1-05 (owner answer Q17)', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();

    // A request for the mobile number M of A1 starts the cooldown of M.
    const first = await resetOtp(c, { login: '9876500001' });
    expect(first.status).toBe(202);
    expect(first.text).toBe(ACC);
    const cookie = setCookiesOf(first)
      .find((text) => text.startsWith(`${DEVICE_COOKIE}=`))
      ?.split(';')[0];
    if (cookie === undefined) throw new Error('no device cookie');
    await w.idle();
    expect(w.fs.sent).toHaveLength(1);

    // Within 60 s, from the same device: R (the registration number of A1, so the cooldown of M)
    // and R2 (no account) give the same answer.
    w.at(30);
    const r = await c.send('post', RESET_OTP, { body: { login: 'WBPRB26R0000001' }, cookie });
    const r2 = await c.send('post', RESET_OTP, { body: { login: 'WBPRB26R0009999' }, cookie });
    for (const res of [r, r2]) {
      expect(res.status).toBe(202);
      expect(res.text).toBe(ACC);
      expect(res.headers['retry-after']).toBeUndefined();
    }
    expect(headersOf(r)).toStrictEqual(headersOf(r2));
    await w.idle();
    expect(w.fs.sent).toHaveLength(1);

    // Only the server log has the limit: 1 line password_reset_limited for R, with the IP
    // address, the request ID and the step, and no recipient.
    const limited = eventsOf(c, 'password_reset_limited');
    expect(limited).toHaveLength(1);
    expect(limited[0]).toMatchObject({
      ip: IPA,
      requestId: r.headers['x-request-id'],
      step: 'otp',
    });
    expect(
      Object.keys(limited[0] ?? {}).filter((key) => /recipient|mobile|login/i.test(key)),
    ).toEqual([]);
    expect(c.logs.text).not.toContain('9876500001');
    expect(c.logs.text).not.toContain('98******01');
  });

  it('TC-R1-06-104 the token is checked before the password rules, so a wrong token shows no account data', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const original = await storedHash(w, a1.id);

    // (a) A wrong token with a password that has the mobile number of A1: the same 422
    // verification_invalid for the 2 logins of A1, a mobile number and a registration number
    // with no account.
    // The wrong tokens: a short text, and a text of the form of a token (43 characters of
    // base64url) that the OTP service did not make.
    const probe = '9876500001ab';
    const answers = [];
    for (const token of ['x', randomToken()]) {
      for (const login of ['9876500001', 'WBPRB26R0000001', '9876500099', 'WBPRB26R0009999']) {
        const res = await complete(c, login, token, probe);
        expectError(res, 422, 'verification_invalid');
        answers.push(withoutRequestId(res));
      }
    }
    expect(answers).toHaveLength(8);
    expect(new Set(answers).size).toBe(1);

    // (b) A right token with a password that is too short: 422 password_too_short, and the
    // token stays. Then the token completes.
    const t1 = await w.tok('password_reset', 'sms', '9876500001', { direct: true });
    expectError(await complete(c, '9876500001', t1, 'short'), 422, 'password_too_short');
    expect(await storedHash(w, a1.id)).toBe(original);
    const done = await complete(c, '9876500001', t1, P3);
    expect(done.status).toBe(204);
    expect(await w.auditEvents('account.password_reset')).toHaveLength(1);
  });

  it('TC-R1-06-105 a limited verify gives the same answer as a wrong code (owner answer Q17)', async () => {
    const w = world();
    w.configure({ OTP_VERIFY_IP_LIMIT: '2' });
    await w.seedA1();
    await w.startW();
    const c = await w.c();
    const otp = await resetOtp(c, { login: '9876500001' });
    expect(otp.text).toBe(ACC);
    const code = await codeAfter(w, 0);
    const wrong = code === '000000' ? '111111' : '000000';

    // 2 wrong codes use the IP limit of the verify; the 3rd verify is limited, also with the
    // right code.
    const answers = [];
    for (const value of [wrong, wrong, code]) {
      const res = await resetVerify(c, { login: '9876500001', code: value });
      expectError(res, 422, 'otp_invalid');
      expect(res.headers['retry-after']).toBeUndefined();
      answers.push(res);
    }
    expect(withoutRequestId(answers[2] as request.Response)).toBe(
      withoutRequestId(answers[0] as request.Response),
    );
    expect(headersOf(answers[2] as request.Response)).toStrictEqual(
      headersOf(answers[0] as request.Response),
    );

    // Only the server log has the limit: 1 line password_reset_limited for the 3rd verify.
    const limited = eventsOf(c, 'password_reset_limited');
    expect(limited).toHaveLength(1);
    expect(limited[0]).toMatchObject({
      ip: IPA,
      requestId: answers[2]?.headers['x-request-id'],
      step: 'verify',
    });
    expect(c.logs.text).not.toContain('9876500001');
    expect(c.logs.text).not.toContain(code);
  });

  it('TC-R1-159-01 a right code with a wrong date of birth gives no token', async () => {
    const w = world();
    await w.seedA1();
    await w.startW();
    const c = await w.c();

    // The right code of A1 with the date of birth of A2: the person has the phone and no token.
    expect((await resetOtp(c, { login: '9876500001' })).status).toBe(202);
    const code = await codeAfter(w, 0);
    const wrongDate = await resetVerify(c, {
      login: '9876500001',
      code,
      dateOfBirth: A2.dateOfBirth,
    });
    expectError(wrongDate, 422, 'verification_invalid');
    expect(wrongDate.text).not.toContain('verificationToken');
    // The code is used up: the right date of birth needs a new code.
    expectError(await resetVerify(c, { login: '9876500001', code }), 422, 'otp_invalid');

    // A wrong code with a wrong date of birth is a wrong code.
    w.at(61);
    const sent = w.fs.sent.length;
    expect((await resetOtp(c, { login: '9876500001' })).status).toBe(202);
    const next = await codeAfter(w, sent);
    const wrong = next === '000000' ? '111111' : '000000';
    expectError(
      await resetVerify(c, { login: '9876500001', code: wrong, dateOfBirth: A2.dateOfBirth }),
      422,
      'otp_invalid',
    );
    expect((await resetVerify(c, { login: '9876500001', code: next })).status).toBe(200);

    const lines = eventsOf(c, 'password_reset_refused');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ reason: 'date_of_birth', step: 'verify', ip: IPA });
    expectNoSecret(c.logs.text, [A1.dateOfBirth, A2.dateOfBirth, code, '9876500001']);
  });

  it('TC-R1-159-02 the complete refuses a wrong date of birth and uses up the token', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const original = await storedHash(w, a1.id);
    // A token from the OTP service: the reset verify did not check the date of birth.
    const token = await resetToken(w, 0, 0);

    // The password has personal data: the answer does not show it.
    expectError(
      await complete(c, '9876500001', token, 'ananyamondal', A2.dateOfBirth),
      422,
      'verification_invalid',
    );
    // 1 date of birth for 1 token.
    expectError(await complete(c, '9876500001', token, P3), 422, 'verification_invalid');
    expect(await storedHash(w, a1.id)).toBe(original);
    expect(await w.auditEvents('account.password_reset')).toHaveLength(0);
    const lines = eventsOf(c, 'password_reset_refused');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      accountId: a1.id,
      reason: 'date_of_birth',
      step: 'complete',
    });

    // The right date of birth with a new token.
    const next = await resetToken(w, 61, 61);
    expect((await complete(c, '9876500001', next, P3)).status).toBe(204);
  });

  it('TC-R1-159-03 a verify or a complete without a date of birth is refused (400)', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const login = '9876500001';
    for (const dateOfBirth of [undefined, '', '14/08/2003', 20030814]) {
      const extra = dateOfBirth === undefined ? {} : { dateOfBirth };
      const verify = await c.send('post', RESET_VERIFY, {
        body: { login, code: '123456', ...extra },
      });
      expectError(verify, 400, 'bad_request');
      const done = await c.send('post', RESET_COMPLETE, {
        body: { login, verificationToken: randomToken(), newPassword: P3, ...extra },
      });
      expectError(done, 400, 'bad_request');
    }
  });

  it('TC-R1-110-96 a password reset sends the password text with the registration number', async () => {
    const w = world();
    const a1 = await w.seedA1();
    expect(a1.registrationNo).toBe('WBPRB26R0000001');
    await w.startW();
    const c = await w.c();
    const noticeJobs = async () =>
      (await w.jobPayloads()).filter((p) => !p.templateCode.startsWith('otp_'));

    const [, verify, done] = await resetFlow(w, c, '9876500001', P3);
    expect(done?.status).toBe(204);
    const jobs = await noticeJobs();
    // The SMS, and the e-mail of R1-122.
    expect(jobs).toHaveLength(2);
    const sms = jobs.find((job) => job.channel === 'sms');
    expect(sms).toMatchObject({
      templateCode: 'account_password_changed_sms',
      channel: 'sms',
      recipient: '9876500001',
      purpose: 'account_security_notice',
    });
    expect(sms?.variables).toStrictEqual({ registrationNumber: 'WBPRB26R0000001' });
    await w.idle();
    const messages = w.fs.sent.filter((m) => m.dltTemplateId === PASSWORD_DLT_ID);
    expect(messages.map((m) => [m.to, m.text])).toEqual([[A1_TO, PWD_TEXT]]);

    // The same complete request again: refused, with no new notice.
    const { verificationToken } = verify?.body as { verificationToken: string };
    const again = await complete(c, '9876500001', verificationToken, P3);
    expectError(again, 422, 'verification_invalid');
    await w.idle();
    expect(await noticeJobs()).toHaveLength(2);
    expect(await w.auditEvents('account.password_reset')).toHaveLength(1);
    expectNoSecret(JSON.stringify([await w.jobPayloads(), w.fs.sent, w.fe.sent]), [P3]);
    expectNoSecret(`${c.logs.text}\n${w.workerLog.text()}`, [P3]);
  });
});
