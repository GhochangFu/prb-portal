'use client';
// The calls of the console screens in the browser to the admin group (planner decision D1). This
// is the only browser file that calls the admin group: the load balancer serves /admin/v1/* on the
// console origin, so the browser sends the cookies of R1-07 itself (same origin), and nothing is
// kept in a cache. No URL has a token, a code or a password: each value goes in the JSON body.
import type { MeView } from './admin-api.server';

export type { MeView };

export type Call<T = undefined> =
  | { status: 'ok'; value: T }
  | {
      status: 'error';
      http: number;
      code: string | undefined;
      retryAfterSeconds: number | undefined;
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
  };
}

// 1 call. `okStatus` is the status of a success; `check` checks the body of a success (no check:
// no body).
async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  okStatus: number,
  options: { body?: unknown; check?: Check<T> } = {},
): Promise<Call<T>> {
  const init: RequestInit = { method, credentials: 'same-origin', cache: 'no-store' };
  if (options.body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(options.body);
  }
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
