'use client';
// The calls of the account screens in the browser to the candidate group C and the OTP service O
// (R1-06 routes, on the origin of the portal). This file and lib/candidate-api.client.ts are the
// only browser files of the portal that call C. The browser sends the session cookie itself (same
// origin), and nothing is kept in a cache. No helper writes a log line or uses a storage, and no
// value goes into a path: each value is in the JSON body.
import type { AccountErrorCode, ApiResult } from './account-api.types';

/** Each call stops after this time and gives { ok: false, kind: 'unavailable' }. */
export const ACCOUNT_API_TIMEOUT_MS = 10_000;

export interface BotCheckSolution {
  challenge: string;
  nonce: string;
}
export interface OtpSent {
  expiresInSeconds: number;
  resendAfterSeconds: number;
}
export interface Verified {
  verificationToken: string;
}
export type Channel = 'sms' | 'email';
export type BotAction = 'otp_request' | 'registration' | 'login';

const ERROR_CODES: ReadonlySet<string> = new Set<AccountErrorCode>([
  'otp_invalid',
  'bot_check_required',
  'verification_invalid',
  'registration_expired',
  'registration_incomplete',
  'account_exists',
  'password_too_short',
  'password_too_long',
  'password_personal_data',
  'current_password_wrong',
  'password_same',
  'too_many_requests',
  'daily_limit_reached',
  'bad_request',
  'unauthorized',
  'forbidden',
  'request_not_open',
  'account_staff_locked',
]);

const UNAVAILABLE = { ok: false, kind: 'unavailable' } as const;

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCode(value: unknown): value is AccountErrorCode {
  return typeof value === 'string' && ERROR_CODES.has(value);
}

// The JSON of a body text, or undefined.
function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

// The value of an expected answer from its JSON body, or undefined for a body of another form.
type Reader<T> = (body: unknown) => T | undefined;

// The answer of 204: no body.
const NO_BODY: Reader<null> = () => null;

// Sends 1 request. The expected status with a body of the expected form gives the value; a known
// error code with a status from 400 to 499 gives the code; each other case gives 'unavailable'.
async function send<T>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body: Fields | undefined,
  expected: number,
  read: Reader<T>,
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ACCOUNT_API_TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    const json = parse(await res.text());
    if (res.status === expected) {
      const value = read(json);
      return value === undefined ? UNAVAILABLE : { ok: true, value };
    }
    if (res.status >= 400 && res.status <= 499 && isObject(json) && isCode(json.error)) {
      return {
        ok: false,
        kind: 'code',
        status: res.status,
        code: json.error,
        retryAfter: res.headers.get('Retry-After'),
      };
    }
    return UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  } finally {
    clearTimeout(timer);
  }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const readOtpSent: Reader<OtpSent> = (body) =>
  isObject(body) && isCount(body.expiresInSeconds) && isCount(body.resendAfterSeconds)
    ? { expiresInSeconds: body.expiresInSeconds, resendAfterSeconds: body.resendAfterSeconds }
    : undefined;

const readVerified: Reader<Verified> = (body) =>
  isObject(body) && body.verified === true && typeof body.verificationToken === 'string'
    ? { verificationToken: body.verificationToken }
    : undefined;

const readRegistrationNumber: Reader<{ registrationNumber: string }> = (body) =>
  isObject(body) && typeof body.registrationNumber === 'string'
    ? { registrationNumber: body.registrationNumber }
    : undefined;

// The key botCheck only when there is a solution (the ValidationPipe refuses other keys).
function botCheckOf(botCheck: BotCheckSolution | undefined): Fields {
  return botCheck === undefined
    ? {}
    : { botCheck: { challenge: botCheck.challenge, nonce: botCheck.nonce } };
}

/** POST /candidate/v1/otp/request (purpose registration). */
export function requestRegistrationOtp(input: {
  channel: Channel;
  recipient: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<OtpSent>> {
  const body = {
    purpose: 'registration',
    channel: input.channel,
    recipient: input.recipient,
    ...botCheckOf(input.botCheck),
  };
  return send('POST', '/candidate/v1/otp/request', body, 202, readOtpSent);
}

/** POST /candidate/v1/otp/verify (purpose registration). */
export function verifyRegistrationOtp(input: {
  channel: Channel;
  recipient: string;
  code: string;
}): Promise<ApiResult<Verified>> {
  const body = {
    purpose: 'registration',
    channel: input.channel,
    recipient: input.recipient,
    code: input.code,
  };
  return send('POST', '/candidate/v1/otp/verify', body, 200, readVerified);
}

/** POST /candidate/v1/registration/start. */
export function startRegistration(input: {
  name: string;
  dateOfBirth: string;
  mobile: string;
  verificationToken: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<{ registrationId: string; expiresInSeconds: number }>> {
  const body = {
    name: input.name,
    dateOfBirth: input.dateOfBirth,
    mobile: input.mobile,
    verificationToken: input.verificationToken,
    ...botCheckOf(input.botCheck),
  };
  return send('POST', '/candidate/v1/registration/start', body, 201, (json) =>
    isObject(json) && typeof json.registrationId === 'string' && isCount(json.expiresInSeconds)
      ? { registrationId: json.registrationId, expiresInSeconds: json.expiresInSeconds }
      : undefined,
  );
}

/** POST /candidate/v1/registration/email. */
export function setRegistrationEmail(input: {
  registrationId: string;
  email: string;
  verificationToken: string;
}): Promise<ApiResult<null>> {
  const body = {
    registrationId: input.registrationId,
    email: input.email,
    verificationToken: input.verificationToken,
  };
  return send('POST', '/candidate/v1/registration/email', body, 204, NO_BODY);
}

/** POST /candidate/v1/registration/complete. */
export function completeRegistration(input: {
  registrationId: string;
  password: string;
}): Promise<ApiResult<{ registrationNumber: string }>> {
  const body = { registrationId: input.registrationId, password: input.password };
  return send('POST', '/candidate/v1/registration/complete', body, 201, readRegistrationNumber);
}

/** POST /candidate/v1/session: the log-in. */
export function logIn(input: {
  login: string;
  password: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<{ registrationNumber: string }>> {
  const body = { login: input.login, password: input.password, ...botCheckOf(input.botCheck) };
  return send('POST', '/candidate/v1/session', body, 200, readRegistrationNumber);
}

/** DELETE /candidate/v1/session: the log-out. */
export function logOut(): Promise<ApiResult<null>> {
  return send('DELETE', '/candidate/v1/session', undefined, 204, NO_BODY);
}

/** GET /candidate/v1/session: the times left of the session. */
export function readSessionTimes(): Promise<
  ApiResult<{ idleExpiresInSeconds: number; absoluteExpiresInSeconds: number }>
> {
  return send('GET', '/candidate/v1/session', undefined, 200, (json) =>
    isObject(json) && isCount(json.idleExpiresInSeconds) && isCount(json.absoluteExpiresInSeconds)
      ? {
          idleExpiresInSeconds: json.idleExpiresInSeconds,
          absoluteExpiresInSeconds: json.absoluteExpiresInSeconds,
        }
      : undefined,
  );
}

/** POST /candidate/v1/session/extend. */
export function extendSession(): Promise<ApiResult<null>> {
  return send('POST', '/candidate/v1/session/extend', {}, 204, NO_BODY);
}

/** POST /candidate/v1/password-reset/otp. */
export function requestResetOtp(input: {
  login: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<OtpSent>> {
  const body = { login: input.login, ...botCheckOf(input.botCheck) };
  return send('POST', '/candidate/v1/password-reset/otp', body, 202, readOtpSent);
}

/** POST /candidate/v1/password-reset/verify. */
export function verifyResetOtp(input: {
  login: string;
  dateOfBirth: string;
  code: string;
}): Promise<ApiResult<Verified>> {
  const body = { login: input.login, dateOfBirth: input.dateOfBirth, code: input.code };
  return send('POST', '/candidate/v1/password-reset/verify', body, 200, readVerified);
}

/** POST /candidate/v1/password-reset/complete. */
export function completeReset(input: {
  login: string;
  dateOfBirth: string;
  verificationToken: string;
  newPassword: string;
}): Promise<ApiResult<null>> {
  const body = {
    login: input.login,
    dateOfBirth: input.dateOfBirth,
    verificationToken: input.verificationToken,
    newPassword: input.newPassword,
  };
  return send('POST', '/candidate/v1/password-reset/complete', body, 204, NO_BODY);
}

/** POST /candidate/v1/account/contact-change/otp. The key oldToken only for the target new. */
export function requestContactOtp(input: {
  channel: Channel;
  target: 'old' | 'new';
  newValue: string;
  oldToken?: string;
}): Promise<ApiResult<OtpSent>> {
  const body = {
    channel: input.channel,
    target: input.target,
    newValue: input.newValue,
    ...(input.target === 'new' && input.oldToken !== undefined ? { oldToken: input.oldToken } : {}),
  };
  return send('POST', '/candidate/v1/account/contact-change/otp', body, 202, readOtpSent);
}

/** POST /candidate/v1/account/contact-change/verify. */
export function verifyContactOtp(input: {
  channel: Channel;
  target: 'old' | 'new';
  newValue: string;
  code: string;
}): Promise<ApiResult<Verified>> {
  const body = {
    channel: input.channel,
    target: input.target,
    newValue: input.newValue,
    code: input.code,
  };
  return send('POST', '/candidate/v1/account/contact-change/verify', body, 200, readVerified);
}

/** POST /candidate/v1/account/contact-change. */
export function changeContact(input: {
  channel: Channel;
  newValue: string;
  oldToken: string;
  newToken: string;
}): Promise<ApiResult<null>> {
  const body = {
    channel: input.channel,
    newValue: input.newValue,
    oldToken: input.oldToken,
    newToken: input.newToken,
  };
  return send('POST', '/candidate/v1/account/contact-change', body, 204, NO_BODY);
}

/** POST /candidate/v1/contact-request/codes (R1-105). The same answer with and without a request. */
export function requestContactCodes(input: {
  registrationNo: string;
  dateOfBirth: string;
  botCheck?: BotCheckSolution;
}): Promise<ApiResult<OtpSent>> {
  const body = {
    registrationNo: input.registrationNo,
    dateOfBirth: input.dateOfBirth,
    ...botCheckOf(input.botCheck),
  };
  return send('POST', '/candidate/v1/contact-request/codes', body, 202, readOtpSent);
}

/** POST /candidate/v1/contact-request/complete (R1-105). */
export function completeContactRequest(input: {
  registrationNo: string;
  dateOfBirth: string;
  mobileCode: string;
  emailCode: string;
}): Promise<ApiResult<null>> {
  const body = {
    registrationNo: input.registrationNo,
    dateOfBirth: input.dateOfBirth,
    mobileCode: input.mobileCode,
    emailCode: input.emailCode,
  };
  return send('POST', '/candidate/v1/contact-request/complete', body, 204, NO_BODY);
}

/** POST /candidate/v1/account/contact-request/refuse (R1-105): "This was not me". */
export function refuseContactRequest(): Promise<ApiResult<null>> {
  return send('POST', '/candidate/v1/account/contact-request/refuse', {}, 204, NO_BODY);
}

/** POST /candidate/v1/bot-check/challenge. */
export function requestChallenge(
  action: BotAction,
): Promise<ApiResult<{ challenge: string; difficultyBits: number; expiresInSeconds: number }>> {
  return send('POST', '/candidate/v1/bot-check/challenge', { action }, 200, (json) =>
    isObject(json) &&
    typeof json.challenge === 'string' &&
    isCount(json.difficultyBits) &&
    isCount(json.expiresInSeconds)
      ? {
          challenge: json.challenge,
          difficultyBits: json.difficultyBits,
          expiresInSeconds: json.expiresInSeconds,
        }
      : undefined,
  );
}
