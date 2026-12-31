// The 2 full API flows of the candidate accounts (R1-06): the registration of TC-R1-06-88, and the
// password reset and the change of the mobile number of TC-R1-06-89. TC-R1-06-87 runs them with
// supertest and the fake clock; the e2e file runs them with fetch on real ports and the real
// clock. Each step checks the status of its test case. A recorder keeps each answer and the
// secrets that the answers give (verification tokens, registration IDs, session tokens,
// challenge signatures), so that a test can look for them in other texts.
import { normalizeName } from '@prb/accounts';
import { solveChallenge } from '@prb/bot-check';
import { expect } from 'vitest';
import {
  ACC,
  ACCOUNT,
  CHALLENGE,
  CODE_PATTERN,
  IPA,
  ORIGIN,
  OTP_REQUEST,
  OTP_VERIFY,
  P1,
  P3,
  SESSION,
  SESSION_SET_COOKIE,
  UA,
  type AccountWorld,
  type ApiApp,
  SESSION_COOKIE,
} from './account-world.js';

export const REG_START = '/candidate/v1/registration/start';
export const REG_EMAIL = '/candidate/v1/registration/email';
export const REG_COMPLETE = '/candidate/v1/registration/complete';
export const RESET_OTP = '/candidate/v1/password-reset/otp';
export const RESET_VERIFY = '/candidate/v1/password-reset/verify';
export const RESET_COMPLETE = '/candidate/v1/password-reset/complete';
export const PASSWORD = '/candidate/v1/account/password';
export const CONTACT_OTP = '/candidate/v1/account/contact-change/otp';
export const CONTACT_VERIFY = '/candidate/v1/account/contact-change/verify';
export const CONTACT_CHANGE = '/candidate/v1/account/contact-change';

// The values of TC-R1-06-88 and TC-R1-06-89.
export const B1 = 'অনন্যা মণ্ডল'.normalize('NFC');
export const B1_DOB = '2003-08-14';
export const B1_MOBILE = '9876500003';
export const B1_EMAIL = 'ananya@example.test';
export const NEW_MOBILE = '9876500004';
export const REGISTERED_DLT_ID = '1207166005430640863';
export const REGISTERED_SUBJECT = 'WBPRB: your registration number';
export const SECURITY_DLT_ID = '1007000000000000015';
export const OTP_DLT_ID = '1207166005457296983';
export const PASSWORD_DLT_ID = '1207166005406234130';
// The resend cooldown of a recipient (60 s) and 1 s more.
export const COOLDOWN_SECONDS = 61;

// The 6 digits of an OTP code in a message: the only pattern of a code of the account tests.
export { CODE_PATTERN };

// An answer of supertest or of fetch: the parts that the flows read.
export interface Answer {
  status: number;
  headers: Record<string, unknown>;
  text: string;
  body: unknown;
}

export type Send = (
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  options?: { body?: unknown; cookie?: string; ip?: string },
) => Promise<Answer>;

// The send of a supertest app, as a Send of the flows.
export function sendOf(app: ApiApp): Send {
  return (method, path, options) => app.send(method, path, options);
}

// The routes whose answer gives a verification token: the OTP verify of O, the contact verify and
// the reset verify.
const VERIFY_PATHS = new Set([OTP_VERIFY, CONTACT_VERIFY, RESET_VERIFY]);

// The values of the header Set-Cookie of an answer.
export function setCookies(answer: Answer): string[] {
  const value = answer.headers['set-cookie'];
  if (typeof value === 'string') return [value];
  return Array.isArray(value) ? value.map(String) : [];
}

// The Cookie header text of the new session of an answer. The answer sets exactly 1 session
// cookie.
export function sessionCookie(answer: Answer): string {
  const tokens = setCookies(answer)
    .map((text) => SESSION_SET_COOKIE.exec(text)?.[1])
    .filter((token) => token !== undefined);
  expect(tokens).toHaveLength(1);
  return `${SESSION_COOKIE}=${tokens[0] ?? ''}`;
}

// A send with fetch to an app that listens on a real port. Each request has X-Forwarded-For (IPA
// by default), the User-Agent of the conventions and the Origin of the portal.
export function fetchSender(baseUrl: string): Send {
  return async (method, path, options = {}) => {
    const headers: Record<string, string> = {
      'X-Forwarded-For': options.ip ?? IPA,
      'User-Agent': UA,
      Origin: ORIGIN,
    };
    if (options.cookie !== undefined) headers.Cookie = options.cookie;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method: method.toUpperCase(),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await res.text();
    const record: Record<string, unknown> = {};
    res.headers.forEach((value, name) => {
      if (name !== 'set-cookie') record[name] = value;
    });
    const cookies = res.headers.getSetCookie();
    if (cookies.length > 0) record['set-cookie'] = cookies;
    const json = (res.headers.get('content-type') ?? '').includes('application/json');
    return { status: res.status, headers: record, text, body: json ? JSON.parse(text) : {} };
  };
}

// The answers of a test and the secrets in them.
export interface Seen {
  // The answers as texts: the status, the headers without the Set-Cookie of the session and the
  // body. The body has no more the value that the answer must give (the verification token of a
  // verify, the registrationId of a start, the challenge of an issue): that value is a secret in
  // each other text.
  texts: string[];
  errors: Answer[]; // the answers with a status of 400 or more
  tokens: string[];
  registrationIds: string[];
  sessionTokens: string[];
  signatures: string[];
}

export function newSeen(): Seen {
  return {
    texts: [],
    errors: [],
    tokens: [],
    registrationIds: [],
    sessionTokens: [],
    signatures: [],
  };
}

// A send that keeps each answer in `seen`.
export function recorded(send: Send, seen: Seen): Send {
  return async (method, path, options) => {
    const answer = await send(method, path, options);
    const headers = { ...answer.headers };
    const cookies = setCookies(answer);
    const others = cookies.filter((text) => !text.startsWith(`${SESSION_COOKIE}=`));
    for (const text of cookies) {
      const token = SESSION_SET_COOKIE.exec(text)?.[1];
      if (token !== undefined) seen.sessionTokens.push(token);
    }
    delete headers['set-cookie'];
    if (others.length > 0) headers['set-cookie'] = others;
    let body: unknown = answer.body;
    if (answer.status < 300 && typeof body === 'object' && body !== null) {
      const given = { ...(body as Record<string, unknown>) };
      // Only a verify answer gives a verification token (global constraints).
      if (VERIFY_PATHS.has(path) && typeof given.verificationToken === 'string') {
        seen.tokens.push(given.verificationToken);
        given.verificationToken = '<given>';
      }
      if (path === REG_START && typeof given.registrationId === 'string') {
        seen.registrationIds.push(given.registrationId);
        given.registrationId = '<given>';
      }
      if (path.endsWith('/bot-check/challenge') && typeof given.challenge === 'string') {
        seen.signatures.push(given.challenge.split('.')[1] ?? '');
        given.challenge = '<given>';
      }
      body = given;
    }
    if (answer.status >= 400) seen.errors.push(answer);
    seen.texts.push(JSON.stringify({ method, path, status: answer.status, headers, body }));
    return answer;
  };
}

// The apps of a flow and the clock.
export interface FlowContext {
  w: AccountWorld;
  c: Send; // the candidate group
  o: Send; // the OTP service
  // The fake clock moves forward; with the real clock the test waits.
  pause(seconds: number): Promise<void>;
}

// The code of the newest OTP message to the address after the first `before` messages, when W is
// idle.
async function codeAfter(
  w: AccountWorld,
  channel: 'sms' | 'email',
  address: string,
  before: number,
): Promise<string> {
  await w.idle();
  const sent: { to: string; text: string }[] = channel === 'sms' ? w.fs.sent : w.fe.sent;
  const message = sent
    .slice(before)
    .filter((m) => m.to === address && CODE_PATTERN.test(m.text))
    .at(-1);
  const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
  if (code === undefined) throw new Error('no OTP message for the recipient');
  return code;
}

// The number of messages of the channel.
function sentCount(w: AccountWorld, channel: 'sms' | 'email'): number {
  return channel === 'sms' ? w.fs.sent.length : w.fe.sent.length;
}

// The address of a message of the fake adapters for a normal recipient.
function addressOf(channel: 'sms' | 'email', normal: string): string {
  return channel === 'sms' ? `+91${normal}` : normal;
}

// A solved challenge of the action, from the challenge route of the app.
export async function solutionOf(send: Send, action: string): Promise<Record<string, string>> {
  const res = await send('post', CHALLENGE, { body: { action } });
  expect(res.status).toBe(200);
  const { challenge } = res.body as { challenge: string };
  return { challenge, nonce: solveChallenge(challenge) };
}

// The OTP request and the verify of a registration on O. Gives the verification token.
async function registrationToken(
  ctx: FlowContext,
  channel: 'sms' | 'email',
  recipient: string,
): Promise<string> {
  const target = { purpose: 'registration', channel, recipient };
  const before = sentCount(ctx.w, channel);
  const requested = await ctx.o('post', OTP_REQUEST, { body: target });
  expect(requested.status).toBe(202);
  expect(requested.text).toBe(ACC);
  const code = await codeAfter(ctx.w, channel, addressOf(channel, recipient), before);
  const verified = await ctx.o('post', OTP_VERIFY, { body: { ...target, code } });
  expect(verified.status).toBe(200);
  const body = verified.body as { verified: unknown; verificationToken: string };
  expect(body.verified).toBe(true);
  return body.verificationToken;
}

export interface RegistrationResult {
  registrationNumber: string;
  cookie: string; // the session of the login after the log out
}

// The values of a registration: B1 by default.
export interface Person {
  name: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
}

const B1_PERSON: Person = { name: B1, dateOfBirth: B1_DOB, mobile: B1_MOBILE, email: B1_EMAIL };

// TC-R1-06-88: the OTP of the mobile number; step 1 with B1; the OTP of the e-mail address; step
// 2; step 3 with P1; GET /account; log out; log in with the registration number and P1;
// GET /account. person: another person than B1 (R1-08, TC-R1-08-74); the account shows its
// stored name (normalizeName).
export async function registrationFlow(
  ctx: FlowContext,
  person: Person = B1_PERSON,
): Promise<RegistrationResult> {
  const { c } = ctx;
  const mobileToken = await registrationToken(ctx, 'sms', person.mobile);
  const start = await c('post', REG_START, {
    body: {
      name: person.name,
      dateOfBirth: person.dateOfBirth,
      mobile: person.mobile,
      verificationToken: mobileToken,
    },
  });
  expect(start.status).toBe(201);
  const { registrationId, expiresInSeconds } = start.body as {
    registrationId: string;
    expiresInSeconds: number;
  };
  expect(registrationId).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(expiresInSeconds).toBe(1800);

  const emailToken = await registrationToken(ctx, 'email', person.email);
  const email = await c('post', REG_EMAIL, {
    body: { registrationId, email: person.email, verificationToken: emailToken },
  });
  expect(email.status).toBe(204);

  const done = await c('post', REG_COMPLETE, { body: { registrationId, password: P1 } });
  expect(done.status).toBe(201);
  const { registrationNumber } = done.body as { registrationNumber: string };
  const first = sessionCookie(done);
  const view = {
    registrationNumber,
    name: normalizeName(person.name),
    dateOfBirth: person.dateOfBirth,
    mobile: person.mobile,
    email: person.email,
  };
  const account = await c('get', ACCOUNT, { cookie: first });
  expect(account.status).toBe(200);
  expect(account.body).toStrictEqual(view);

  const out = await c('delete', SESSION, { cookie: first });
  expect(out.status).toBe(204);
  const login = await c('post', SESSION, { body: { login: registrationNumber, password: P1 } });
  expect(login.status).toBe(200);
  expect(login.body).toStrictEqual({ registrationNumber });
  const cookie = sessionCookie(login);
  const again = await c('get', ACCOUNT, { cookie });
  expect(again.status).toBe(200);
  expect(again.body).toStrictEqual(view);
  return { registrationNumber, cookie };
}

// A contact_change token from the 2 routes of the session: the OTP request (after `before`, for
// example 1 step of the clock), the code of the newest OTP message to `to` from FS or FE, the
// verify. `to` is the normal recipient that gets the code (the value of the account for the target
// old). The target new needs oldToken, a valid token of the current value (owner answer Q18). The
// only contact_change token helper of the account tests.
export async function contactToken(
  w: AccountWorld,
  send: Send,
  cookie: string,
  input: {
    channel: 'sms' | 'email';
    target: 'old' | 'new';
    newValue: string;
    to: string;
    oldToken?: string;
  },
  before?: () => void,
): Promise<string> {
  const { channel, target, newValue, oldToken } = input;
  before?.();
  const count = sentCount(w, channel);
  const requested = await send('post', CONTACT_OTP, {
    cookie,
    body: { channel, target, newValue, ...(oldToken === undefined ? {} : { oldToken }) },
  });
  expect(requested.status).toBe(202);
  expect(requested.text).toBe(ACC);
  const code = await codeAfter(w, channel, addressOf(channel, input.to), count);
  const verified = await send('post', CONTACT_VERIFY, {
    cookie,
    body: { channel, target, newValue, code },
  });
  expect(verified.status).toBe(200);
  const body = verified.body as { verified: unknown; verificationToken: string };
  expect(body.verified).toBe(true);
  return body.verificationToken;
}

export interface ResetAndChangeResult {
  resetToken: string;
  oldToken: string;
  newToken: string;
  endedCookie: string; // the session that the log out ended
  cookie: string; // the session of the login with the new mobile number
}

// TC-R1-06-89: a solved challenge of otp_request; the reset OTP for the registration number; the
// verify with the code from FS; the complete with P3; a login with P3; the change of the mobile
// number to 9876500004 with the OTP of the old number and of the new number; log out; a login with
// 9876500004 and P3 (200); a login with 9876500003 and P3 (401). Each login has a solved challenge
// of login (BOT_CHECK_IP_FREE=1).
export async function resetAndChangeFlow(
  ctx: FlowContext,
  registrationNumber: string,
): Promise<ResetAndChangeResult> {
  const { c, w } = ctx;
  const botCheck = await solutionOf(c, 'otp_request');
  const before = sentCount(w, 'sms');
  const otp = await c('post', RESET_OTP, { body: { login: registrationNumber, botCheck } });
  expect(otp.status).toBe(202);
  expect(otp.text).toBe(ACC);
  const code = await codeAfter(w, 'sms', addressOf('sms', B1_MOBILE), before);
  const verify = await c('post', RESET_VERIFY, {
    body: { login: registrationNumber, dateOfBirth: B1_DOB, code },
  });
  expect(verify.status).toBe(200);
  const resetToken = (verify.body as { verificationToken: string }).verificationToken;
  const done = await c('post', RESET_COMPLETE, {
    body: {
      login: registrationNumber,
      dateOfBirth: B1_DOB,
      verificationToken: resetToken,
      newPassword: P3,
    },
  });
  expect(done.status).toBe(204);

  const login = await c('post', SESSION, {
    body: { login: B1_MOBILE, password: P3, botCheck: await solutionOf(c, 'login') },
  });
  expect(login.status).toBe(200);
  const first = sessionCookie(login);

  // The reset OTP and the OTP of the old number go to the same number: the cooldown is between.
  await ctx.pause(COOLDOWN_SECONDS);
  const sms = { channel: 'sms', newValue: NEW_MOBILE } as const;
  const oldToken = await contactToken(w, c, first, { ...sms, target: 'old', to: B1_MOBILE });
  const newToken = await contactToken(w, c, first, {
    ...sms,
    target: 'new',
    to: NEW_MOBILE,
    oldToken,
  });
  const change = await c('post', CONTACT_CHANGE, {
    cookie: first,
    body: { channel: 'sms', newValue: NEW_MOBILE, oldToken, newToken },
  });
  expect(change.status).toBe(204);
  const endedCookie = sessionCookie(change);

  const out = await c('delete', SESSION, { cookie: endedCookie });
  expect(out.status).toBe(204);
  const newLogin = await c('post', SESSION, {
    body: { login: NEW_MOBILE, password: P3, botCheck: await solutionOf(c, 'login') },
  });
  expect(newLogin.status).toBe(200);
  const cookie = sessionCookie(newLogin);
  const oldLogin = await c('post', SESSION, {
    body: { login: B1_MOBILE, password: P3, botCheck: await solutionOf(c, 'login') },
  });
  expect(oldLogin.status).toBe(401);
  expect(oldLogin.body).toStrictEqual({
    error: 'unauthorized',
    requestId: oldLogin.headers['x-request-id'],
  });
  return { resetToken, oldToken, newToken, endedCookie, cookie };
}
