// The form token of the action forms of the drive configuration (R1-29, planner decision P11): the
// HMAC-SHA256 of the drive and the version, with the session token as the key. A form of another
// session, drive or version does not have this token. packages/config is closed, so the console
// has no secret of its own; the main CSRF defence stays the Origin check of the admin group.
// No 'server-only': the e2e tests make the token of a forged form with formTokenOf. node:crypto
// cannot go into a browser bundle, and test/boundaries.test.ts checks that no browser code loads a
// .server module.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** base64url(HMAC-SHA256(key = session token, 'drive-act:<code>:<version>')). */
export function formTokenOf(sessionToken: string, code: string, version: string): string {
  return createHmac('sha256', sessionToken)
    .update(`drive-act:${code}:${version}`)
    .digest('base64url');
}

/** true only for a text that is the token of the session, the drive and the version. */
export function formTokenOk(
  sessionToken: string,
  code: string,
  version: string,
  given: unknown,
): boolean {
  if (typeof given !== 'string') return false;
  const expected = Buffer.from(formTokenOf(sessionToken, code, version), 'utf8');
  const actual = Buffer.from(given, 'utf8');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
