// The password reset with an OTP (R1-06, design 16 "The password reset uses OTP", owner answers Q5,
// Q9 and Q12): the OTP request (with the bot check), the verify and the complete. The login text is
// the mobile number or the registration number; the OTP goes only to the mobile number of the
// account. No answer shows whether an account exists. The complete changes the hash 1 time for 1
// token, writes the audit rows, ends all sessions, removes the lock and sends the security notice.
import { solveChallenge } from '@prb/bot-check';
import { verifyPassword } from '@prb/accounts';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { UUID_V4 } from './helpers.js';
import {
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
  records,
  sessionCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from './account-world.js';
import { withoutRequestId } from './registration-helpers.js';

const world = useAccountWorld();

const RESET_OTP = '/candidate/v1/password-reset/otp';
const RESET_VERIFY = '/candidate/v1/password-reset/verify';
const RESET_COMPLETE = '/candidate/v1/password-reset/complete';
const CHALLENGE = '/candidate/v1/bot-check/challenge';

// The defaults of the bot check (owner answer Q4).
const BOT_CHECK_DEFAULTS = {
  BOT_CHECK_IP_FREE: '10',
  BOT_CHECK_DEVICE_FREE: '5',
  BOT_CHECK_DIFFICULTY_BITS: '18',
};
const REDACTED_CHANGED = { redacted: true, changed: true };
const SECURITY_DLT_ID = '1007000000000000015';
const A1_TO = '+919876500001';
const CODE_PATTERN = /\b([0-9]{6})\b/;

function resetOtp(
  app: ApiApp,
  body: Record<string, unknown>,
  ip?: string,
): Promise<request.Response> {
  return app.send('post', RESET_OTP, { body, ...(ip === undefined ? {} : { ip }) });
}

function resetVerify(app: ApiApp, body: Record<string, unknown>): Promise<request.Response> {
  return app.send('post', RESET_VERIFY, { body });
}

function complete(
  app: ApiApp,
  login: string,
  verificationToken: string,
  newPassword: string,
): Promise<request.Response> {
  return app.send('post', RESET_COMPLETE, { body: { login, verificationToken, newPassword } });
}

function loginOf(app: ApiApp, login: string, password: string): Promise<request.Response> {
  return app.send('post', SESSION, { body: { login, password } });
}

// The code of the newest OTP message to the recipient after the first `before` SMS messages.
async function codeAfter(w: AccountWorld, before: number, to = A1_TO): Promise<string> {
  await w.idle();
  const message = w.fs.sent
    .slice(before)
    .filter((m) => m.to === to && m.dltTemplateId !== SECURITY_DLT_ID)
    .at(-1);
  const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
  if (code === undefined) throw new Error('no OTP message for the recipient');
  return code;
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

    // The security notice to the mobile number of A1.
    await w.idle();
    const notices = w.fs.sent.filter((m) => m.dltTemplateId === SECURITY_DLT_ID);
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

    // A second request at the same clock: 429 with the same Retry-After (the decoy has the same
    // cooldown).
    const knownAgain = await resetOtp(c, { login: 'WBPRB26R0000001' });
    const unknownAgain = await resetOtp(c, { login: 'WBPRB26R0009999' });
    expectError(knownAgain, 429, 'too_many_requests');
    expectError(unknownAgain, 429, 'too_many_requests');
    expect(knownAgain.headers['retry-after']).toBe('60');
    expect(unknownAgain.headers['retry-after']).toBe(knownAgain.headers['retry-after']);

    // No answer and no log line has a mobile number.
    for (const res of [known, unknown, ananya, free, decoy, right, knownAgain, unknownAgain]) {
      expect(res.text).not.toMatch(/[6-9][0-9]{9}/);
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
    // (c) The rules run first: 422 password_personal_data, and T1 is not consumed.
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
    const missing = await c.send('post', RESET_COMPLETE, { body: { login, newPassword: P4 } });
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
    expect(await w.keys('sess:*')).toEqual([]);
    const after = await loginOf(c, '9876500001', P3);
    expect(after.status).toBe(200);
    expect(sessionCookiesOf(after)).toHaveLength(1);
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
});
