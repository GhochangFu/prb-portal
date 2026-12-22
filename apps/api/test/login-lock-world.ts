// The helpers of the candidate tests of the login limit (R1-46): the addresses of the test-case
// file, a hasher that records the stored-hash argument of each verify, a wrong login, the check of
// a refused login, and the Redis keys of a subject and an IP address.
import { parseLogin } from '@prb/accounts';
import type request from 'supertest';
import { expect } from 'vitest';
import type { AccountRuntime, PasswordHasher } from '../src/account/account.runtime.js';
import { loginSubjects, type LoginSubjects } from '../src/account/session/login-attempts.store.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { loginLimitKeys } from '../src/common/login-limit/login-limit.store.js';
import {
  P2,
  SESSION,
  SESSION_COOKIE,
  eventsOf,
  expectError,
  setCookiesOf,
  type AccountWorld,
  type ApiApp,
  type Row,
} from './account-world.js';

// The addresses of the test-case file (IPC differs from IPC of account-world.ts).
export const IPA = '203.0.113.7';
export const IPB = '203.0.113.8';
export const IPC = '203.0.113.9';

// IPN(n) of the test-case file.
export function ipn(n: number): string {
  return `198.51.100.${String(n)}`;
}

// VERIFY of the test-case file: verify records the stored-hash argument, and hash counts the new
// hashes. The option hasher of w.c().
export function recordingHasher(calls: { hash: number; verify: string[] }) {
  return (inner: PasswordHasher): PasswordHasher => ({
    hash(password) {
      calls.hash += 1;
      return inner.hash(password);
    },
    verify(stored, password) {
      calls.verify.push(stored);
      return inner.verify(stored, password);
    },
    needsRehash: (stored) => inner.needsRehash(stored),
    dummyHash: inner.dummyHash,
  });
}

// The runtime of the candidate group of an app.
export function runtimeOf(app: ApiApp): AccountRuntime {
  return app.app.get<AccountRuntime>(ACCOUNT_RUNTIME, { strict: false });
}

// The dummy hash of the hasher of an app.
export function dummyOf(app: ApiApp): string {
  return runtimeOf(app).hasher.dummyHash;
}

// A login of the login text with the password (default the wrong password P2) from ip.
export function loginFrom(
  app: ApiApp,
  login: string,
  password: string,
  ip = IPA,
): Promise<request.Response> {
  return app.send('post', SESSION, { body: { login, password }, ip });
}

// A wrong login (P2) of the login text from ip.
export function wrongLogin(app: ApiApp, login: string, ip = IPA): Promise<request.Response> {
  return loginFrom(app, login, P2, ip);
}

// A 429 too_many_requests with Retry-After and no session cookie.
export function expectRefused(res: request.Response, retryAfter: number): void {
  expectError(res, 429, 'too_many_requests');
  expect(res.headers['retry-after']).toBe(String(retryAfter));
  for (const text of setCookiesOf(res)) {
    expect(text.startsWith(`${SESSION_COOKIE}=`)).toBe(false);
  }
}

// The Redis keys of the login limit of a subject and an IP address in the world.
export function candidateKeys(
  w: AccountWorld,
  subject: string,
  ip: string,
): { account: string; pair: string; claim: string } {
  return loginLimitKeys(
    { hmacKey: w.env.SESSION_HMAC_KEY ?? '', prefix: 'login:lim:' },
    subject,
    ip,
  );
}

// The audit rows of the action.
export function lockRows(w: AccountWorld, action: string): Promise<Row[]> {
  return w.auditEvents(action);
}

// The sorted header names of an answer.
export function headerNames(res: request.Response): string[] {
  return Object.keys(res.headers).sort();
}

// "The 401" of R1-72: 401 unauthorized with no Retry-After, no session cookie and no trust cookie.
export function expectWrong401(res: request.Response): void {
  expectError(res, 401, 'unauthorized');
  expect(res.headers['retry-after']).toBeUndefined();
  for (const text of setCookiesOf(res)) {
    expect(text.startsWith(`${SESSION_COOKIE}=`)).toBe(false);
    expect(text.startsWith('__Host-prb_trust=')).toBe(false);
  }
}

// The body of an answer with no requestId.
function bodyWithoutRequestId(res: request.Response): unknown {
  const body = { ...(res.body as Record<string, unknown>) };
  delete body.requestId;
  return body;
}

// "Equal answers" of R1-72: the same status, the same header names, the same body without
// requestId, and the same Retry-After (or none in both).
export function expectEqualAnswers(a: request.Response, b: request.Response): void {
  expect(a.status).toBe(b.status);
  expect(headerNames(a)).toEqual(headerNames(b));
  expect(bodyWithoutRequestId(a)).toEqual(bodyWithoutRequestId(b));
  expect(a.headers['retry-after']).toBe(b.headers['retry-after']);
}

// "Delay X at ip" of R1-72: w.at(0), then 5 logins of the text with the password from ip; each is
// 401.
export async function delay(
  app: ApiApp,
  w: AccountWorld,
  login: string,
  ip: string,
  password = P2,
): Promise<void> {
  w.at(0);
  for (let i = 0; i < 5; i += 1) {
    expectError(await loginFrom(app, login, password, ip), 401, 'unauthorized');
  }
}

// The 2 subjects of a login text (R1-72): the visible subject and the hidden subject.
export function subjectsOf(text: string, accountId?: string): LoginSubjects {
  return loginSubjects(parseLogin(text), accountId);
}

// The count of the pair counter of a subject and an IP address, or null.
export function pairCount(w: AccountWorld, subject: string, ip: string): Promise<string | null> {
  return w.redis.hget(candidateKeys(w, subject, ip).pair, 'count');
}

// The count of the account counter of a subject, or null.
export function accountCount(w: AccountWorld, subject: string): Promise<string | null> {
  return w.redis.hget(candidateKeys(w, subject, IPA).account, 'count');
}

// "No session" of R1-72: the check of an answer. The answer has no session cookie, the number of
// session keys did not grow, and no new log line login_succeeded is there.
export async function noSessionCheck(
  app: ApiApp,
  w: AccountWorld,
): Promise<(res: request.Response) => Promise<void>> {
  const sessionKeys = async () => (await w.keys('sess:*')).filter((key) => SESSION_KEY.test(key));
  const keys = (await sessionKeys()).length;
  const lines = eventsOf(app, 'login_succeeded').length;
  return async (res) => {
    for (const text of setCookiesOf(res)) {
      expect(text.startsWith(`${SESSION_COOKIE}=`)).toBe(false);
    }
    expect((await sessionKeys()).length).toBeLessThanOrEqual(keys);
    expect(eventsOf(app, 'login_succeeded')).toHaveLength(lines);
  };
}

const SESSION_KEY = /^sess:[0-9a-f]{64}$/;
