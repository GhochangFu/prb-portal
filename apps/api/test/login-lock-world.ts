// The helpers of the candidate tests of the login limit (R1-46): the addresses of the test-case
// file, a hasher that records the stored-hash argument of each verify, a wrong login, the check of
// a refused login, and the Redis keys of a subject and an IP address.
import type request from 'supertest';
import { expect } from 'vitest';
import type { AccountRuntime, PasswordHasher } from '../src/account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../src/account/tokens.js';
import { loginLimitKeys } from '../src/common/login-limit/login-limit.store.js';
import {
  P2,
  SESSION,
  SESSION_COOKIE,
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
