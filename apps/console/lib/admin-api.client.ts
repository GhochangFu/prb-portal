'use client';
// The calls of the console screens in the browser to the admin group (planner decision D1). This
// is the only browser file that calls the admin group: the load balancer serves /admin/v1/* on the
// console origin, so the browser sends the cookies of R1-07 itself (same origin), and nothing is
// kept in a cache. No URL has a token, a code or a password: each value goes in the JSON body.
import { OUTCOME_KINDS, type ContactOutcome } from './contact-view';
import type { MeView } from './admin-api.server';

export type { MeView };

export type Call<T = undefined> =
  | { status: 'ok'; value: T }
  | {
      status: 'error';
      http: number;
      code: string | undefined;
      retryAfterSeconds: number | undefined;
      /** The code of file_invalid (R1-131): the check of an uploaded file. */
      fileCode?: string | undefined;
    }
  | { status: 'failed' }; // a network error

type Check<T> = (body: unknown) => body is T;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

async function bodyOf(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown;
  } catch {
    return undefined;
  }
}

// The wait of a 429: the field retryAfterSeconds of the body, else the header Retry-After.
function retryAfterOf(res: Response, body: unknown): number | undefined {
  if (isObject(body) && typeof body.retryAfterSeconds === 'number') return body.retryAfterSeconds;
  const header = res.headers.get('retry-after');
  if (header === null || !/^[0-9]+$/.test(header.trim())) return undefined;
  return Number(header.trim());
}

function errorOf(res: Response, body: unknown): Call<never> {
  return {
    status: 'error',
    http: res.status,
    code: isObject(body) && typeof body.error === 'string' ? body.error : undefined,
    retryAfterSeconds: retryAfterOf(res, body),
    fileCode: isObject(body) && typeof body.code === 'string' ? body.code : undefined,
  };
}

// 1 call. `okStatus` is the status of a success; `check` checks the body of a success (no check:
// no body).
async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  okStatus: number,
  options: { body?: unknown; check?: Check<T>; headers?: Record<string, string> } = {},
): Promise<Call<T>> {
  const init: RequestInit = { method, credentials: 'same-origin', cache: 'no-store' };
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  if (Object.keys(headers).length > 0) init.headers = headers;
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    return { status: 'failed' };
  }
  const body =
    options.check === undefined && res.status === okStatus ? undefined : await bodyOf(res);
  if (res.status !== okStatus) return errorOf(res, body);
  if (options.check === undefined) return { status: 'ok', value: undefined as T };
  return options.check(body) ? { status: 'ok', value: body } : errorOf(res, undefined);
}

function isNext(body: unknown): body is { next: 'totp' | 'enrol' } {
  return isObject(body) && (body.next === 'totp' || body.next === 'enrol');
}

function isEnrolment(body: unknown): body is { secret: string; otpauthUri: string } {
  return isObject(body) && typeof body.secret === 'string' && typeof body.otpauthUri === 'string';
}

function isRecoveryCodes(body: unknown): body is { recoveryCodes: string[] } {
  return isObject(body) && isStringList(body.recoveryCodes);
}

function isMe(body: unknown): body is MeView {
  return (
    isObject(body) &&
    typeof body.id === 'string' &&
    typeof body.email === 'string' &&
    typeof body.name === 'string' &&
    typeof body.role === 'string' &&
    typeof body.passwordMustChange === 'boolean' &&
    Array.isArray(body.permissions)
  );
}

/** POST /admin/v1/session: step 1 (the e-mail and the password as typed). */
export async function signIn(body: {
  email: string;
  password: string;
}): Promise<Call<{ next: 'totp' | 'enrol' }>> {
  const result = await call('POST', '/admin/v1/session', 200, { body, check: isNext });
  return result.status === 'ok' ? { status: 'ok', value: { next: result.value.next } } : result;
}

/** POST /admin/v1/session/second-factor: the TOTP code or a recovery code. */
export function secondFactor(body: { code: string } | { recoveryCode: string }): Promise<Call> {
  return call('POST', '/admin/v1/session/second-factor', 204, { body });
}

/** POST /admin/v1/session/enrol: the secret of the new TOTP enrolment (1 time). */
export async function startEnrolment(): Promise<Call<{ secret: string; otpauthUri: string }>> {
  const result = await call('POST', '/admin/v1/session/enrol', 200, { check: isEnrolment });
  return result.status === 'ok'
    ? { status: 'ok', value: { secret: result.value.secret, otpauthUri: result.value.otpauthUri } }
    : result;
}

/** POST /admin/v1/session/enrol/verify: the first code; the answer has the 10 recovery codes. */
export async function verifyEnrolment(code: string): Promise<Call<{ recoveryCodes: string[] }>> {
  const result = await call('POST', '/admin/v1/session/enrol/verify', 200, {
    body: { code },
    check: isRecoveryCodes,
  });
  return result.status === 'ok'
    ? { status: 'ok', value: { recoveryCodes: result.value.recoveryCodes } }
    : result;
}

/** PUT /admin/v1/me/password. */
export function changePassword(body: {
  currentPassword: string;
  newPassword: string;
}): Promise<Call> {
  return call('PUT', '/admin/v1/me/password', 204, { body });
}

/** DELETE /admin/v1/session: the sign-out. */
export function signOut(): Promise<Call> {
  return call('DELETE', '/admin/v1/session', 204);
}

/** GET /admin/v1/me: the staff member of the session. */
export function loadMe(): Promise<Call<MeView>> {
  return call('GET', '/admin/v1/me', 200, { check: isMe });
}

// The dashboard (R1-24 Task 10).
import type { StatisticCount, StatisticsBody } from './admin-api.server';
import type { SessionEnd } from './session-warning';

/** The header of the automatic refresh: the admin group does not move the idle end (Q4). */
const BACKGROUND_HEADER = 'X-Prb-Background';

// The end of the staff session (R1-52).
function isSessionEnd(body: unknown): body is SessionEnd {
  return (
    isObject(body) &&
    typeof body.expiresInSeconds === 'number' &&
    Number.isFinite(body.expiresInSeconds) &&
    (body.endsBy === 'idle' || body.endsBy === 'absolute')
  );
}

function sessionEndOf(result: Call<SessionEnd>): Call<SessionEnd> {
  return result.status === 'ok'
    ? {
        status: 'ok',
        value: { expiresInSeconds: result.value.expiresInSeconds, endsBy: result.value.endsBy },
      }
    : result;
}

/**
 * GET /admin/v1/session: the end of the session. The timer of the warning reads in the background
 * (X-Prb-Background: 1), so the read does not move the idle end (R1-24 Q4).
 */
export async function readSession(options: { background: boolean }): Promise<Call<SessionEnd>> {
  const headers: Record<string, string> = options.background ? { [BACKGROUND_HEADER]: '1' } : {};
  return sessionEndOf(
    await call('GET', '/admin/v1/session', 200, { check: isSessionEnd, headers }),
  );
}

/**
 * POST /admin/v1/session/extend: "Stay signed in", a real action of the staff member. It never
 * has the background header.
 */
export async function extendSession(): Promise<Call<SessionEnd>> {
  return sessionEndOf(
    await call('POST', '/admin/v1/session/extend', 200, { body: {}, check: isSessionEnd }),
  );
}

// The staff password reset (R1-45). The e-mail, the code, the token and the password go only in
// the JSON body, never in a URL.

/** POST /admin/v1/password-reset/otp: the same answer for each e-mail address. */
export function requestPasswordReset(email: string): Promise<Call> {
  return call('POST', '/admin/v1/password-reset/otp', 202, { body: { email } });
}

function isVerified(body: unknown): body is { verificationToken: string } {
  return isObject(body) && typeof body.verificationToken === 'string';
}

/** POST /admin/v1/password-reset/verify: the code of the e-mail gives a verification token. */
export async function verifyPasswordReset(
  email: string,
  code: string,
): Promise<Call<{ verificationToken: string }>> {
  const result = await call('POST', '/admin/v1/password-reset/verify', 200, {
    body: { email, code },
    check: isVerified,
  });
  return result.status === 'ok'
    ? { status: 'ok', value: { verificationToken: result.value.verificationToken } }
    : result;
}

/** POST /admin/v1/password-reset/complete: the new password. The answer gives no session. */
export function completePasswordReset(
  email: string,
  verificationToken: string,
  newPassword: string,
): Promise<Call> {
  return call('POST', '/admin/v1/password-reset/complete', 204, {
    body: { email, verificationToken, newPassword },
  });
}

function isCountList(value: unknown): value is StatisticCount[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isObject(item) &&
        (typeof item.value === 'string' || item.value === null) &&
        (item.name === undefined || typeof item.name === 'string') &&
        typeof item.count === 'number',
    )
  );
}

function isStatistics(body: unknown): body is StatisticsBody {
  return (
    isObject(body) &&
    typeof body.driveCode === 'string' &&
    (typeof body.calculatedAt === 'string' || body.calculatedAt === null) &&
    typeof body.applications === 'number' &&
    [
      body.byStage,
      body.byState,
      body.byCategory,
      body.byGender,
      body.byDistrict,
      body.byPost,
    ].every(isCountList)
  );
}

/**
 * GET /admin/v1/dashboard/drives/:driveCode/statistics. The automatic refresh (background) sends
 * the header X-Prb-Background: 1; the button "Refresh" sends no such header.
 */
export async function loadStatistics(
  driveCode: string,
  options: { background: boolean },
): Promise<Call<StatisticsBody>> {
  const init: RequestInit = { method: 'GET', credentials: 'same-origin', cache: 'no-store' };
  if (options.background) init.headers = { [BACKGROUND_HEADER]: '1' };
  let res: Response;
  try {
    res = await fetch(
      `/admin/v1/dashboard/drives/${encodeURIComponent(driveCode)}/statistics`,
      init,
    );
  } catch {
    return { status: 'failed' };
  }
  const body = await bodyOf(res);
  if (res.status !== 200) return errorOf(res, body);
  return isStatistics(body) ? { status: 'ok', value: body } : errorOf(res, undefined);
}

// The helpdesk search (R1-25, planner decision P11). The search form sends the JSON body to the
// console route POST /helpdesk/search (not to the admin group): the route checks the form token
// and calls the admin group. The search text is only in the body, never in a URL.
import type { HelpdeskSearchAnswer } from './admin-api.server';
import { isMessageAnswer, type MessageAnswerView } from './message-view';

export type HelpdeskSearchCall =
  | { status: 'ok'; value: HelpdeskSearchAnswer }
  | { status: 'ended' } // 401: the session ended
  | { status: 'forbidden' } // 403
  | { status: 'failed'; requestId: string | undefined }; // each other answer, or no answer

function isSearchAnswer(body: unknown): body is HelpdeskSearchAnswer {
  return (
    isObject(body) &&
    typeof body.kind === 'string' &&
    typeof body.more === 'boolean' &&
    Array.isArray(body.items) &&
    body.items.every(isObject)
  );
}

/** POST /helpdesk/search with the checked body and the form token. */
export async function postHelpdeskSearch(
  body: Record<string, string>,
): Promise<HelpdeskSearchCall> {
  let res: Response;
  try {
    res = await fetch('/helpdesk/search', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { status: 'failed', requestId: undefined };
  }
  const parsed = await bodyOf(res);
  if (res.status === 401) return { status: 'ended' };
  if (res.status === 403) return { status: 'forbidden' };
  if (res.status === 200 && isSearchAnswer(parsed)) return { status: 'ok', value: parsed };
  const requestId =
    isObject(parsed) && typeof parsed.requestId === 'string' ? parsed.requestId : undefined;
  return { status: 'failed', requestId };
}

/** The answer of the search of the sent messages (R1-114). */
export type MessageSearchCall =
  | { status: 'ok'; value: MessageAnswerView }
  | { status: 'ended' }
  | { status: 'forbidden' }
  | { status: 'failed'; requestId: string | undefined };

/** POST /messages/search with the checked body and the form token. */
export async function postMessageSearch(body: Record<string, string>): Promise<MessageSearchCall> {
  let res: Response;
  try {
    res = await fetch('/messages/search', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { status: 'failed', requestId: undefined };
  }
  const parsed = await bodyOf(res);
  if (res.status === 401) return { status: 'ended' };
  if (res.status === 403) return { status: 'forbidden' };
  if (res.status === 200 && isMessageAnswer(parsed)) return { status: 'ok', value: parsed };
  const requestId =
    isObject(parsed) && typeof parsed.requestId === 'string' ? parsed.requestId : undefined;
  return { status: 'failed', requestId };
}

// The contact changes (R1-105). The forms send their JSON body to the route handlers of the
// console: each entry is only in the body, never in a URL.
function isOutcome(body: unknown): body is ContactOutcome {
  return isObject(body) && OUTCOME_KINDS.some((kind) => kind === body.kind);
}

/** 1 POST to a route handler of /contact-changes. No answer of the known form: `unavailable`. */
export async function postContact(
  path: string,
  body: Record<string, string>,
): Promise<ContactOutcome> {
  const unavailable: ContactOutcome = { kind: 'error', code: 'unavailable' };
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return unavailable;
  }
  const parsed = await bodyOf(res);
  return isOutcome(parsed) ? parsed : unavailable;
}

// The new staff account (R1-106). The first password is only in the body of the 201 answer.
interface NewStaffAnswer {
  id: string;
  initialPassword: string;
  firstPasswordExpiresAt: string;
}

function isNewStaff(body: unknown): body is NewStaffAnswer {
  return (
    isObject(body) &&
    typeof body.id === 'string' &&
    typeof body.initialPassword === 'string' &&
    typeof body.firstPasswordExpiresAt === 'string'
  );
}

/** POST /admin/v1/staff. It gives only the 3 named fields of a 201 answer. */
export async function createStaff(body: {
  email: string;
  name: string;
  role: string;
  reason: string;
}): Promise<Call<NewStaffAnswer>> {
  const { email, name, role, reason } = body;
  const result = await call('POST', '/admin/v1/staff', 201, {
    body: { email, name, role, reason },
    check: isNewStaff,
  });
  if (result.status !== 'ok') return result;
  const { id, initialPassword, firstPasswordExpiresAt } = result.value;
  return { status: 'ok', value: { id, initialPassword, firstPasswordExpiresAt } };
}

// The upload of the official PDF of an advertisement (R1-131).
export interface PdfUploadLink {
  uploadId: string;
  url: string;
  headers: Record<string, string>;
}

function isPdfUploadLink(body: unknown): body is PdfUploadLink {
  return (
    isObject(body) &&
    typeof body.uploadId === 'string' &&
    typeof body.url === 'string' &&
    isObject(body.headers) &&
    Object.values(body.headers).every((value) => typeof value === 'string')
  );
}

/** POST /admin/v1/drives/:code/official-pdf/uploads: the signed link for the PUT of the file. */
export function startPdfUpload(
  code: string,
  body: { contentType: string; sizeBytes: number; sha256: string },
): Promise<Call<PdfUploadLink>> {
  const path = `/admin/v1/drives/${encodeURIComponent(code)}/official-pdf/uploads`;
  return call('POST', path, 200, { body, check: isPdfUploadLink });
}

/** POST /admin/v1/drives/:code/official-pdf/:uploadId/confirm: the check of the stored file. */
export function confirmPdfUpload(code: string, uploadId: string): Promise<Call> {
  const drive = encodeURIComponent(code);
  const path = `/admin/v1/drives/${drive}/official-pdf/${encodeURIComponent(uploadId)}/confirm`;
  return call('POST', path, 200, { body: {} });
}

/** The longest time of the PUT: 10 MB on a slow line. */
const PUT_TIMEOUT_MS = 600_000;

/**
 * The PUT of the file to the store with the signed link: true when the store has it. No cookie goes to
 * the store. The browser sets Content-Length itself.
 */
export async function putPdf(link: PdfUploadLink, file: Blob): Promise<boolean> {
  const headers = Object.entries(link.headers).filter(
    ([name]) => name.toLowerCase() !== 'content-length',
  );
  try {
    const res = await fetch(link.url, {
      method: 'PUT',
      headers,
      body: file,
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(PUT_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}
