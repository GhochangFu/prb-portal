// The session cookie of the answer of a change of a secret (owner answer Q9). A rotation gives the
// cookie of the new token. A refused rotation (item gate run 4 G5: a password reset ended all
// sessions first) clears the cookie with the same attributes and Max-Age=0. 'keep': no rotation
// (a change of the e-mail address), no Set-Cookie.
import { cookieText } from '@prb/http';
import type { Response } from 'express';
import { SESSION_COOKIE } from './session.store.js';

export type SessionCookieChange = { token: string } | 'clear' | 'keep';

export function appendSessionCookie(res: Response, change: SessionCookieChange): void {
  if (change === 'keep') return;
  // append, not setHeader: an answer can set more than 1 cookie.
  res.append(
    'Set-Cookie',
    change === 'clear'
      ? cookieText(SESSION_COOKIE, '', { maxAgeSeconds: 0 })
      : cookieText(SESSION_COOKIE, change.token),
  );
}
