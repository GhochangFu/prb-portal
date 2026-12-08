// The values of a request of the candidate group: the client IP address and the request ID (the
// functions of @prb/http, pre-flight ruling S8 (a)), and the session that LoginGuard found. The
// body, the headers and the cookies of the caller never set the session: only LoginGuard sets it,
// after the session store found the token.
import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { SessionRecord } from './session/session.store.js';

export { clientIpOf, requestIdOf } from '@prb/http';

export interface RequestSession {
  token: string;
  record: SessionRecord;
}

type SessionFields = Request & {
  sessionUser?: unknown;
  sessionRecord?: SessionRecord;
  sessionToken?: string;
};

// Called only by LoginGuard: the session user (role candidate), the record and the token.
export function attachSession(req: Request, token: string, record: SessionRecord): void {
  const target = req as SessionFields;
  target.sessionUser = { id: record.accountId, role: 'candidate' };
  target.sessionRecord = record;
  target.sessionToken = token;
}

// The session of the request. Throws UnauthorizedException (401) when LoginGuard set none.
export function sessionOf(req: Request): RequestSession {
  const { sessionToken, sessionRecord } = req as SessionFields;
  if (sessionToken === undefined || sessionRecord === undefined) {
    throw new UnauthorizedException();
  }
  return { token: sessionToken, record: sessionRecord };
}
