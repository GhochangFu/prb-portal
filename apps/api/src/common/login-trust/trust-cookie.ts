// The cookie of a trusted device (R1-70, planner decision P2). The value is <token>.<sig>: token is
// 32 random bytes in base64url (43 characters), and sig is the base64url of HMAC-SHA256(hmacKey,
// "login-trust:v1:" + token) (43 characters). The label makes a session token (HMAC of
// "session:" + token) a different value. The value names no account and has no time. The key is
// SESSION_HMAC_KEY or STAFF_SESSION_HMAC_KEY: no new secret.
//
// The default import of node:crypto: a test can spy on crypto.timingSafeEqual.
import crypto from 'node:crypto';
import { cookieText } from '@prb/http';

export const TRUST_COOKIE = '__Host-prb_trust';
export const STAFF_TRUST_COOKIE = '__Host-prb_staff_trust';

const VALUE_FORM = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;
const LABEL = 'login-trust:v1:';

function signatureOf(hmacKey: string, token: string): string {
  return crypto.createHmac('sha256', hmacKey).update(`${LABEL}${token}`).digest('base64url');
}

// A new token and its cookie value <token>.<sig>.
export function makeTrustValue(hmacKey: string): { token: string; value: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, value: `${token}.${signatureOf(hmacKey, token)}` };
}

// The token of a value with the form [A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43} and a good signature,
// else null. It never throws. A well-formed value runs crypto.timingSafeEqual 1 time; a value of
// another form runs it 0 times.
export function readTrustValue(hmacKey: string, text: string): string | null {
  const match = VALUE_FORM.exec(text);
  if (match === null) return null;
  const [, token = '', sig = ''] = match;
  const expected = Buffer.from(signatureOf(hmacKey, token), 'latin1');
  const given = Buffer.from(sig, 'latin1');
  return crypto.timingSafeEqual(given, expected) ? token : null;
}

// The token of the trust cookie of a Cookie header. undefined: no header, no cookie of the name, 2
// or more cookies of the name, or a value that readTrustValue refuses.
export function trustTokenOf(
  cookieHeader: string | undefined,
  name: string,
  hmacKey: string,
): string | undefined {
  if (cookieHeader === undefined) return undefined;
  const values: string[] = [];
  for (const part of cookieHeader.split(';')) {
    const pair = part.trim();
    const equals = pair.indexOf('=');
    if (equals > 0 && pair.slice(0, equals) === name) values.push(pair.slice(equals + 1));
  }
  if (values.length !== 1) return undefined;
  return readTrustValue(hmacKey, values[0] ?? '') ?? undefined;
}

// The Set-Cookie text of a trust: cookieText(name, value, { maxAgeSeconds: lifeSeconds }).
export function trustCookieText(name: string, value: string, lifeSeconds: number): string {
  return cookieText(name, value, { maxAgeSeconds: lifeSeconds });
}
