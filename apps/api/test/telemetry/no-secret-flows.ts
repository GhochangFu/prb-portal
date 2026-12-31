// The flows of TC-R1-40-60 to TC-R1-40-64 (test support, not a test): the 4 services of SVC with
// their memory handles, the 5 flows with the real routes, the failure paths, and the capture X of
// all outputs (the log lines of the 4 services, the writes of the test process to its standard
// output and standard error, the text of each span and each metric point). Each flow step checks
// its success status. The values of the flows are kept with their kind: a failed search names the
// kind, never the value.
import { randomUUID } from 'node:crypto';
import { withAudit } from '@prb/audit';
import { createLogger } from '@prb/http/logger';
import { createStaffPasswordHasher, insertStaffAccount, loadArgon2Params } from '@prb/staff';
import { adminTestEnv, testPassword } from '@prb/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { LOGGER } from '@prb/http';
import type { Logger } from 'pino';
import request from 'supertest';
import { expect } from 'vitest';
import { createApp } from '../../src/app.factory.js';
import { loadApiConfig } from '../../src/config.js';
import {
  CODE_PATTERN,
  OTP_REQUEST,
  OTP_VERIFY,
  SESSION,
  SESSION_SET_COOKIE,
  T0,
  type ApiApp,
  type Server,
} from '../account-world.js';
import { LogCapture } from '../helpers.js';
import { PERS1, PROFILE } from '../profile-world.js';
import { totpAt, stepOf } from '../staff-totp.js';
import { hit, spanText } from './hit.js';
import type { SvcWorld } from './svc-world.js';

// The values of the conventions of the test-case file.
export const MOB = '9876543210';
export const MOB2 = '9123456780';
export const EMAIL = 'rahim.sk@example.in';
export const EMAIL2 = 'rahim.sk2@example.in';
export const IP = '203.0.113.9';
export const AAD = '234123412346';
export const AADS = '2341 2341 2346';
export const NAME_BN = 'রহিম শেখ';
export const WRONG = 'Wrong#Pass2026';
export const STAFF_EMAIL = 'sa.flows@prb.example.test';
const DOB = '1998-05-20';

const REG_START = '/candidate/v1/registration/start';
const REG_EMAIL = '/candidate/v1/registration/email';
const REG_COMPLETE = '/candidate/v1/registration/complete';
const RESET_OTP = '/candidate/v1/password-reset/otp';
const RESET_VERIFY = '/candidate/v1/password-reset/verify';
const RESET_COMPLETE = '/candidate/v1/password-reset/complete';
const STAFF_SESSION = '/admin/v1/session';
const STAFF_SECOND_FACTOR = '/admin/v1/session/second-factor';
const STAFF_ENROL = '/admin/v1/session/enrol';
const STAFF_ENROL_VERIFY = '/admin/v1/session/enrol/verify';
const STAFF_PASSWORD = '/admin/v1/me/password';
const PORTAL_ORIGIN = 'https://portal.prb.example.test';
const CONSOLE_ORIGIN = 'https://console.prb.example.test';
const STAFF_PENDING_SET_COOKIE =
  /^__Host-prb_staff_pending=([A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=300$/;
const STAFF_SESSION_SET_COOKIE =
  /^__Host-prb_staff=([A-Za-z0-9_-]{43}); Path=\/; HttpOnly; Secure; SameSite=Strict$/;
// The resend cooldown of a recipient (60 s) and 1 s more.
const COOLDOWN_SECONDS = 61;
const TOTP_STEP_SECONDS = 30;

export type Kind =
  | 'otp code'
  | 'password'
  | 'totp secret'
  | 'otpauth uri'
  | 'totp code'
  | 'recovery code'
  | 'aadhaar number'
  | 'session cookie'
  | 'pending cookie'
  | 'verification token'
  | 'registration id';

export interface FlowValue {
  kind: Kind;
  value: string;
}

export interface FlowValues {
  values: FlowValue[]; // the values of TC-R1-40-60
  tokens: FlowValue[]; // the values of TC-R1-40-62
  candidateId: string;
  z1: string; // the TOTP code of the enrolment
  r1: string; // the first recovery code
  candidateCookie: string; // the session of the login with PW2
  aadhaarVersion: number; // the profile version after the Aadhaar number
}

export interface Services {
  c: ApiApp;
  m: ApiApp;
  o: ApiApp;
  workerLog: LogCapture;
  // The logger of the worker: the shared factory with the base of the worker, on L(W).
  workerLogger: Logger;
  close(): Promise<void>;
}

type Send = ApiApp['send'];

// A send with X-Forwarded-For IP and the Origin of the app.
function sender(server: Server, origin: string): Send {
  return (method, path, options = {}) => {
    let call = request(server)
      [method](path)
      .set('X-Forwarded-For', options.ip ?? IP)
      .set('User-Agent', 'prb-test/1.0');
    if (options.cookie !== undefined) call = call.set('Cookie', options.cookie);
    const from = options.origin === undefined ? origin : options.origin;
    if (from !== null) call = call.set('Origin', from);
    return options.body === undefined ? call : call.send(options.body as object);
  };
}

function cookieOf(res: request.Response, pattern: RegExp, name: string): string {
  const value = res.headers['set-cookie'] as unknown;
  const list = Array.isArray(value)
    ? (value as string[])
    : typeof value === 'string'
      ? [value]
      : [];
  for (const text of list) {
    const token = pattern.exec(text)?.[1];
    if (token !== undefined) return `${name}=${token}`;
  }
  throw new Error(`no cookie ${name}`);
}

const tokenOfCookie = (cookie: string): string => cookie.slice(cookie.indexOf('=') + 1);

async function until(check: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 15_000;
  while (!check()) {
    if (Date.now() > end) throw new Error(`no ${what} after 15 s`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// Starts C, M (with the fake clock of the world for the staff), O and W with the log level of the
// world environment. M is an admin group app made here: the account world gives M no clock.
export async function startServices(svc: SvcWorld): Promise<Services> {
  const { w } = svc;
  const workerLog = await svc.startW({ changes: { LOG_LEVEL: w.env.LOG_LEVEL ?? 'info' } });
  const c = await w.c();
  const o = await w.o();
  const config = loadApiConfig({
    ...w.env,
    ...adminTestEnv(),
    NODE_ENV: 'test',
    API_GROUP: 'admin',
    PORT: '3000',
    CENTRAL_DATABASE_URL: w.pg.adminGroupUrl,
    REDIS_URL: w.ra.url,
    LOG_LEVEL: w.env.LOG_LEVEL ?? 'info',
    TRUST_PROXY_HOPS: '1',
  });
  const logs = new LogCapture();
  const telemetry = w.handle('prb-api-admin');
  const nest: NestExpressApplication = await createApp(config, {
    logStream: logs,
    ...(telemetry === undefined ? {} : { telemetry }),
    staff: { now: () => w.now() },
  });
  await nest.init();
  const server = nest.getHttpServer() as Server;
  const m: ApiApp = { app: nest, server, logs, send: sender(server, CONSOLE_ORIGIN) };
  const workerLogger = createLogger(
    { logLevel: w.env.LOG_LEVEL === 'debug' ? 'debug' : 'info', base: { service: 'worker' } },
    workerLog,
  );
  return {
    c: { ...c, send: sender(c.server, PORTAL_ORIGIN) },
    m,
    o: { ...o, send: sender(o.server, PORTAL_ORIGIN) },
    workerLog,
    workerLogger,
    async close() {
      await nest.close();
      await w.pg.guardOff('prb_central', async (client) => {
        await client.query('delete from public.staff_recovery_code');
        await client.query('delete from public.staff_permission_grant');
        await client.query('delete from public.staff_account');
      });
    },
  };
}

// The logger of a Nest app.
export function loggerOf(app: ApiApp): Logger {
  return app.app.get<Logger>(LOGGER, { strict: false });
}

// The newest code of the message to the address after the first `before` messages.
async function codeAfter(
  svc: SvcWorld,
  channel: 'sms' | 'email',
  address: string,
  before: number,
): Promise<string> {
  const sent = (): { to: string; text: string }[] =>
    (channel === 'sms' ? svc.w.fs.sent : svc.w.fe.sent)
      .slice(before)
      .filter((m) => m.to === address);
  await until(() => sent().length > 0, `${channel} message`);
  const code = CODE_PATTERN.exec(sent().at(-1)?.text ?? '')?.[1];
  if (code === undefined) throw new Error('no code in the message');
  return code;
}

const countOf = (svc: SvcWorld, channel: 'sms' | 'email'): number =>
  channel === 'sms' ? svc.w.fs.sent.length : svc.w.fe.sent.length;

// The OTP request of a registration on O. Gives the code of the message.
async function registrationCode(
  svc: SvcWorld,
  s: Services,
  channel: 'sms' | 'email',
  recipient: string,
): Promise<string> {
  const before = countOf(svc, channel);
  const res = await s.o.send('post', OTP_REQUEST, {
    body: { purpose: 'registration', channel, recipient },
  });
  expect(res.status, 'OTP request').toBe(202);
  return codeAfter(svc, channel, channel === 'sms' ? `+91${recipient}` : recipient, before);
}

async function verifyRegistration(
  s: Services,
  channel: 'sms' | 'email',
  recipient: string,
  code: string,
): Promise<string> {
  const res = await s.o.send('post', OTP_VERIFY, {
    body: { purpose: 'registration', channel, recipient, code },
  });
  expect(res.status, 'OTP verify').toBe(200);
  return (res.body as { verificationToken: string }).verificationToken;
}

// A registration draft of the mobile number and the e-mail address up to the step complete. Gives
// the registration ID, the codes and the tokens.
async function draft(
  svc: SvcWorld,
  s: Services,
  mobile: string,
  email: string,
  name: string,
  onCode?: (code: string) => Promise<void>,
): Promise<{ registrationId: string; codes: string[]; tokens: string[] }> {
  const smsCode = await registrationCode(svc, s, 'sms', mobile);
  if (onCode !== undefined) await onCode(smsCode);
  const smsToken = await verifyRegistration(s, 'sms', mobile, smsCode);
  const start = await s.c.send('post', REG_START, {
    body: { name, dateOfBirth: DOB, mobile, verificationToken: smsToken },
  });
  expect(start.status, 'registration start').toBe(201);
  const { registrationId } = start.body as { registrationId: string };
  const emailCode = await registrationCode(svc, s, 'email', email);
  const emailToken = await verifyRegistration(s, 'email', email, emailCode);
  const added = await s.c.send('post', REG_EMAIL, {
    body: { registrationId, email, verificationToken: emailToken },
  });
  expect(added.status, 'registration email').toBe(204);
  return { registrationId, codes: [smsCode, emailCode], tokens: [smsToken, emailToken] };
}

// The 5 flows of TC-R1-40-60, in order.
export async function runFlows(svc: SvcWorld, s: Services): Promise<FlowValues> {
  const { w } = svc;
  const pw1 = testPassword('candidate');
  const pw2 = testPassword('candidate');
  const fp = testPassword('staff');
  const spw = testPassword('staff');
  const values: FlowValue[] = [
    { kind: 'password', value: pw1 },
    { kind: 'password', value: pw2 },
    { kind: 'password', value: fp },
    { kind: 'password', value: spw },
  ];
  const tokens: FlowValue[] = [];
  const sessionCookie = (res: request.Response): string => {
    const cookie = cookieOf(res, SESSION_SET_COOKIE, '__Host-prb_session');
    tokens.push({ kind: 'session cookie', value: tokenOfCookie(cookie) });
    return cookie;
  };

  // (1) The candidate registration with NAME_BN, MOB, EMAIL and PW1.
  const made = await draft(svc, s, MOB, EMAIL, NAME_BN);
  for (const code of made.codes) values.push({ kind: 'otp code', value: code });
  for (const token of made.tokens) tokens.push({ kind: 'verification token', value: token });
  tokens.push({ kind: 'registration id', value: made.registrationId });
  const done = await s.c.send('post', REG_COMPLETE, {
    body: { registrationId: made.registrationId, password: pw1 },
  });
  expect(done.status, 'registration complete').toBe(201);
  sessionCookie(done);

  // (2) The candidate login with MOB and PW1.
  const login1 = await s.c.send('post', SESSION, { body: { login: MOB, password: pw1 } });
  expect(login1.status, 'candidate login').toBe(200);
  sessionCookie(login1);

  // (3) The password reset to PW2 (after the resend cooldown of MOB), then a login with PW2.
  w.at(COOLDOWN_SECONDS);
  const before = countOf(svc, 'sms');
  const otp = await s.c.send('post', RESET_OTP, { body: { login: MOB } });
  expect(otp.status, 'reset OTP').toBe(202);
  const c3 = await codeAfter(svc, 'sms', `+91${MOB}`, before);
  values.push({ kind: 'otp code', value: c3 });
  const verify = await s.c.send('post', RESET_VERIFY, {
    body: { login: MOB, dateOfBirth: DOB, code: c3 },
  });
  expect(verify.status, 'reset verify').toBe(200);
  const resetToken = (verify.body as { verificationToken: string }).verificationToken;
  tokens.push({ kind: 'verification token', value: resetToken });
  const reset = await s.c.send('post', RESET_COMPLETE, {
    body: {
      login: MOB,
      dateOfBirth: DOB,
      verificationToken: resetToken,
      newPassword: pw2,
    },
  });
  expect(reset.status, 'reset complete').toBe(204);
  const login2 = await s.c.send('post', SESSION, { body: { login: MOB, password: pw2 } });
  expect(login2.status, 'candidate login with the new password').toBe(200);
  const candidateCookie = sessionCookie(login2);

  // (4) The staff flows of the super admin with the first password FP.
  const hasher = await createStaffPasswordHasher(loadArgon2Params({}));
  const passwordHash = await hasher.hash(fp);
  const staffId = randomUUID();
  await withAudit(
    w.pg.appDb('prb_central'),
    {
      actorId: null,
      actorRole: 'system',
      action: 'test.seed',
      objectType: 'staff_account',
      objectId: staffId,
      ip: null,
    },
    (trx) =>
      insertStaffAccount(trx, {
        id: staffId,
        email: STAFF_EMAIL,
        name: 'RINA DAS',
        role: 'super_admin',
        passwordHash,
        firstPasswordExpiresAt: new Date(w.now().getTime() + 259_200_000),
        now: w.now(),
      }),
  );
  const staffValues = await staffFlows(svc, s, fp, spw, tokens);
  values.push(...staffValues.values);

  // (5) The profile: the Aadhaar number AAD, then the read.
  const personal = await s.c.send('put', `${PROFILE}/personal`, {
    body: { version: 0, ...PERS1 },
    cookie: candidateCookie,
  });
  expect(personal.status, 'profile personal').toBe(200);
  const aadhaar = await s.c.send('put', `${PROFILE}/aadhaar`, {
    body: { version: 1, aadhaar: AAD },
    cookie: candidateCookie,
  });
  expect(aadhaar.status, 'profile aadhaar').toBe(200);
  const read = await s.c.send('get', PROFILE, { cookie: candidateCookie });
  expect(read.status, 'profile read').toBe(200);
  values.push({ kind: 'aadhaar number', value: AAD }, { kind: 'aadhaar number', value: AADS });

  const candidateId = await w.central(async (client) => {
    const result = await client.query<{ id: string }>(
      'select id from candidate_account where mobile = $1',
      [MOB],
    );
    return result.rows[0]?.id ?? '';
  });
  expect(candidateId).not.toBe('');
  return {
    values,
    tokens,
    candidateId,
    z1: staffValues.z1,
    r1: staffValues.r1,
    candidateCookie,
    aadhaarVersion: 2,
  };
}

// Step 1 of the staff login. Gives the pending cookie.
async function step1(s: Services, password: string, tokens: FlowValue[]): Promise<string> {
  const res = await s.m.send('post', STAFF_SESSION, { body: { email: STAFF_EMAIL, password } });
  expect(res.status, 'staff step 1').toBe(200);
  const pending = cookieOf(res, STAFF_PENDING_SET_COOKIE, '__Host-prb_staff_pending');
  tokens.push({ kind: 'pending cookie', value: tokenOfCookie(pending) });
  return pending;
}

function staffCookie(res: request.Response, tokens: FlowValue[]): string {
  const cookie = cookieOf(res, STAFF_SESSION_SET_COOKIE, '__Host-prb_staff');
  tokens.push({ kind: 'session cookie', value: tokenOfCookie(cookie) });
  return cookie;
}

// The staff flow of TC-R1-40-60 (4): login with FP, the enrolment, the password change to SPW, log
// out, login with SPW and R1, log out, login with SPW and Z2 of the next TOTP step.
async function staffFlows(
  svc: SvcWorld,
  s: Services,
  fp: string,
  spw: string,
  tokens: FlowValue[],
): Promise<{ values: FlowValue[]; z1: string; r1: string }> {
  const { w } = svc;
  const values: FlowValue[] = [];
  const pending = await step1(s, fp, tokens);
  const start = await s.m.send('post', STAFF_ENROL, { cookie: pending });
  expect(start.status, 'staff enrolment start').toBe(200);
  const { secret, otpauthUri } = start.body as { secret: string; otpauthUri: string };
  values.push({ kind: 'totp secret', value: secret }, { kind: 'otpauth uri', value: otpauthUri });
  const z1 = totpAt(secret, stepOf(w.now().getTime()));
  values.push({ kind: 'totp code', value: z1 });
  const verify = await s.m.send('post', STAFF_ENROL_VERIFY, {
    body: { code: z1 },
    cookie: pending,
  });
  expect(verify.status, 'staff enrolment verify').toBe(200);
  const { recoveryCodes } = verify.body as { recoveryCodes: string[] };
  expect(recoveryCodes).toHaveLength(10);
  for (const code of recoveryCodes) {
    values.push(
      { kind: 'recovery code', value: code },
      { kind: 'recovery code', value: code.replaceAll('-', '') },
      { kind: 'recovery code', value: code.toLowerCase() },
    );
  }
  const enrolled = staffCookie(verify, tokens);

  const changed = await s.m.send('put', STAFF_PASSWORD, {
    body: { currentPassword: fp, newPassword: spw },
    cookie: enrolled,
  });
  expect(changed.status, 'staff password change').toBe(204);
  const out1 = await s.m.send('delete', STAFF_SESSION, { cookie: staffCookie(changed, tokens) });
  expect(out1.status, 'staff log out').toBe(204);

  const r1 = recoveryCodes[0] ?? '';
  const pendingR = await step1(s, spw, tokens);
  const withRecovery = await s.m.send('post', STAFF_SECOND_FACTOR, {
    body: { recoveryCode: r1 },
    cookie: pendingR,
  });
  expect(withRecovery.status, 'staff login with a recovery code').toBe(204);
  const out2 = await s.m.send('delete', STAFF_SESSION, {
    cookie: staffCookie(withRecovery, tokens),
  });
  expect(out2.status, 'staff log out').toBe(204);

  // The next TOTP step of the test clock.
  w.at((w.now().getTime() - T0) / 1000 + TOTP_STEP_SECONDS);
  const z2 = totpAt(secret, stepOf(w.now().getTime()));
  values.push({ kind: 'totp code', value: z2 });
  const pendingZ = await step1(s, spw, tokens);
  const withCode = await s.m.send('post', STAFF_SECOND_FACTOR, {
    body: { code: z2 },
    cookie: pendingZ,
  });
  expect(withCode.status, 'staff login with a TOTP code').toBe(204);
  staffCookie(withCode, tokens);
  return { values, z1, r1 };
}

// The failure paths of TC-R1-40-63. Gives the values of the row.
export async function runFailurePaths(
  svc: SvcWorld,
  s: Services,
  flows: FlowValues,
): Promise<string[]> {
  const expectError = (res: request.Response, status: number, error: string, what: string) => {
    expect(res.status, what).toBe(status);
    expect((res.body as { error?: unknown }).error, what).toBe(error);
  };
  // The OTP verify with 000000 and 666666, then the right code, and a draft of MOB2 for the
  // complete with the password `short`.
  const wrongCodes = async (code: string): Promise<void> => {
    for (const wrong of ['000000', '666666']) {
      if (wrong === code) continue;
      const res = await s.o.send('post', OTP_VERIFY, {
        body: { purpose: 'registration', channel: 'sms', recipient: MOB2, code: wrong },
      });
      expectError(res, 422, 'otp_invalid', `OTP verify with ${wrong}`);
    }
  };
  const made = await draft(svc, s, MOB2, EMAIL2, 'RAHIM SK', wrongCodes);
  const short = await s.c.send('post', REG_COMPLETE, {
    body: { registrationId: made.registrationId, password: 'short' },
  });
  expectError(short, 422, 'password_too_short', 'registration complete with a short password');

  // The candidate login with the wrong password: 401 unauthorized (the code of R1-06).
  const login = await s.c.send('post', SESSION, { body: { login: MOB, password: WRONG } });
  expectError(login, 401, 'unauthorized', 'candidate login with a wrong password');

  // The staff second factor with Z1 again and with R1 again.
  const tokens: FlowValue[] = [];
  const spwPending = async (): Promise<string> => {
    const spw = flows.values.filter((v) => v.kind === 'password')[3]?.value ?? '';
    return step1(s, spw, tokens);
  };
  const pending = await spwPending();
  const again = await s.m.send('post', STAFF_SECOND_FACTOR, {
    body: { code: flows.z1 },
    cookie: pending,
  });
  expectError(again, 401, 'second_factor_invalid', 'staff second factor with Z1 again');
  const recovery = await s.m.send('post', STAFF_SECOND_FACTOR, {
    body: { recoveryCode: flows.r1 },
    cookie: pending,
  });
  expectError(recovery, 401, 'second_factor_invalid', 'staff second factor with R1 again');

  // The Aadhaar number with a wrong check digit.
  const aadhaar = await s.c.send('put', `${PROFILE}/aadhaar`, {
    body: { version: flows.aadhaarVersion, aadhaar: '234123412347' },
    cookie: flows.candidateCookie,
  });
  expectError(aadhaar, 422, 'aadhaar_invalid', 'a wrong Aadhaar number');

  return ['000000', '666666', WRONG, flows.z1, flows.r1, '234123412347', '2341 2341 2347'];
}

// The writes of the test process to its standard output and standard error from start() to
// stop(). Each write still goes out.
export interface OutputCapture {
  text(): string;
  stop(): void;
}

export function captureOutput(): OutputCapture {
  const chunks: string[] = [];
  const streams = [process.stdout, process.stderr];
  const originals = streams.map((stream) => stream.write.bind(stream));
  streams.forEach((stream, index) => {
    const original = originals[index];
    if (original === undefined) return;
    stream.write = (chunk: unknown, ...rest: unknown[]) => {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
      return (original as (...args: unknown[]) => boolean)(chunk, ...rest);
    };
  });
  return {
    text: () => chunks.join(''),
    stop() {
      streams.forEach((stream, index) => {
        const original = originals[index];
        if (original !== undefined) stream.write = original;
      });
    },
  };
}

// The text X: the log lines of the 4 services, the output of the process, the text of each span
// and each metric point. Each log line is on its own line.
export async function captureAll(
  svc: SvcWorld,
  s: Services,
  output: OutputCapture,
): Promise<{ text: string; logLines: string[] }> {
  const points = await svc.points();
  const logLines = [s.c, s.m, s.o].flatMap((app) => app.logs.lines).concat(s.workerLog.lines);
  const text = [
    ...logLines,
    output.text(),
    ...svc.spans().map(spanText),
    ...points.map((point) => JSON.stringify(point)),
  ].join('\n');
  return { text, logLines };
}

// The kinds of the values that X holds (empty: no value in X). Never the values.
export function kindsIn(text: string, values: readonly FlowValue[]): Kind[] {
  return [...new Set(values.filter((v) => hit(v.value, text)).map((v) => v.kind))];
}
