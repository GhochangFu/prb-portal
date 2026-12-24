// The session of a request of the candidate group, which LoginGuard found. The body, the headers
// and the cookies of the caller never set the session: only LoginGuard sets it, after the session
// store found the token. The client IP address and the request ID come from @prb/http (pre-flight
// ruling S8 (a)).
import { UnauthorizedException } from '@nestjs/common';
import { findAccountById, sessionEnded, type CandidateAccount } from '@prb/accounts';
import type { Request } from 'express';
import type { Kysely } from 'kysely';
import type { SessionRecord, SessionStore } from './session/session.store.js';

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

export interface SessionAccount extends RequestSession {
  account: CandidateAccount;
}

// The rule for a session of an account that is not there: the session ends, then 401. An error of
// Redis at the end goes to the caller (its own failure path, a log line and 500).
export async function endSessionOfMissingAccount(
  sessions: SessionStore,
  token: string,
): Promise<never> {
  await sessions.end(token);
  throw new UnauthorizedException();
}

// The session of the request and its account. The session of an account that is not there ends,
// then 401 (endSessionOfMissingAccount). A staff lock or its unlock (R1-116) after the check of
// LoginGuard gives 401 too. An error of the read or of Redis goes to the caller.
export async function sessionAccountOf(
  deps: { db: Kysely<unknown>; sessions: SessionStore },
  req: Request,
): Promise<SessionAccount> {
  const session = sessionOf(req);
  const account = await findAccountById(deps.db, session.record.accountId);
  if (account === undefined) return endSessionOfMissingAccount(deps.sessions, session.token);
  if (sessionEnded(account.access, session.record.createdAt)) throw new UnauthorizedException();
  return { ...session, account };
}
