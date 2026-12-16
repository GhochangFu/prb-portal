// The helpers of the staff tests of the login limit (R1-46): the addresses of the test-case file,
// a hasher that records its calls, the wrong TOTP codes of a step and the step 1 of an e-mail. It
// adds to staff-world.ts and imports nothing from the candidate world.
import type { StaffPasswordHasher } from '@prb/staff';
import { loginLimitKeys } from '../src/common/login-limit/login-limit.store.js';
import { IPA, SESSION, code, type ApiApp, type StaffWorld } from './staff-world.js';

export { IPA, IPB } from './staff-world.js';
export const IPC = '203.0.113.9';

// IPN(n) of the test-case file.
export function ipn(n: number): string {
  return `198.51.100.${String(n)}`;
}

// VERIFY of the test-case file: verify records the stored-hash argument, and hash counts the new
// hashes. The option hasher of w.m().
export function recordingHasher(calls: { hash: number; verify: string[] }) {
  return (inner: StaffPasswordHasher): StaffPasswordHasher => ({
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

// n TOTP codes that are not a code of the steps s-1 to s+1 of the secret.
export function wrongCodes(secret: string, step: number, n: number): string[] {
  const accepted = [step - 1, step, step + 1].map((s) => code(secret, s));
  const wrong: string[] = [];
  for (let value = 100000; wrong.length < n; value += 1) {
    if (!accepted.includes(String(value))) wrong.push(String(value));
  }
  return wrong;
}

// Step 1 with an e-mail and a password (POST /admin/v1/session).
export function step1Of(
  m: ApiApp,
  email: string,
  password: string,
  ip: string = IPA,
): ReturnType<ApiApp['send']> {
  return m.send('post', SESSION, { body: { email, password }, ip });
}

// The key names of the staff login limit of a subject and an IP address.
export function staffKeys(
  w: StaffWorld,
  subject: string,
  ip: string,
): { account: string; pair: string; claim: string } {
  return loginLimitKeys(
    { hmacKey: w.env.STAFF_SESSION_HMAC_KEY ?? '', prefix: 'staff:lim:' },
    subject,
    ip,
  );
}

// The sorted header names of an answer.
export function headerNames(res: { headers: Record<string, unknown> }): string[] {
  return Object.keys(res.headers).sort();
}
