// The audit context of a request (design 14). The actor comes only from the login session, from
// the fixed role anonymous (a route with no session), or at the login from the account store row
// of the login. The IP address comes from the connection (Express req.ip, with the setting
// TRUST_PROXY_HOPS), and the request ID from the HTTP logger. The body and the headers of the
// browser never set the actor.
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { isAuditIp, type AuditContext } from '@prb/audit';
import { requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { sessionUserOf, type SessionUser } from '../common/session-user.js';

export type AuditAction = Pick<
  AuditContext,
  | 'action'
  | 'objectType'
  | 'objectId'
  | 'oldValue'
  | 'newValue'
  | 'reason'
  | 'orderNo'
  | 'reasonRequired'
>;

type AuditActor =
  | { actorId: SessionUser['id']; actorRole: SessionUser['role'] }
  | { actorId: null; actorRole: 'anonymous' };

// The 1 builder of the context (pre-flight ruling S8 (b)). Throws BadRequestException (400) when
// req.ip is not an IP address that PostgreSQL inet accepts. With a TRUST_PROXY_HOPS that is too
// high, req.ip is an X-Forwarded-For entry of the client: a bad entry must not give a 500.
function contextOf(req: Request, actor: AuditActor, action: AuditAction): AuditContext {
  const ip = req.ip;
  // The same check as validateAuditContext. ip === undefined only narrows the type.
  if (ip === undefined || !isAuditIp(ip)) throw new BadRequestException();
  // The fields after the spread are all the fields of AuditContext that are not in AuditAction,
  // so an action object with more fields cannot set the actor, the address or the request ID.
  return {
    ...action,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    ip,
    device: req.get('user-agent') ?? null,
    requestId: requestIdOf(req),
  };
}

// The context of a route with a session. Throws UnauthorizedException (401) when the request has
// no valid session user, and BadRequestException (400) for a bad req.ip.
export function auditContextOf(req: Request, action: AuditAction): AuditContext {
  const user = sessionUserOf(req);
  if (user === undefined) throw new UnauthorizedException();
  return contextOf(req, { actorId: user.id, actorRole: user.role }, action);
}

// The context of a route with no session (registration, password reset): actorId null, actorRole
// anonymous. The same check of req.ip (400).
export function anonymousAuditContextOf(req: Request, action: AuditAction): AuditContext {
  return contextOf(req, { actorId: null, actorRole: 'anonymous' }, action);
}

// The context of a write of a candidate account for its own login, before a session exists (the
// rehash of the password hash at the login): the actor is the account (role candidate). accountId
// must come from the account store row of the login, never from the body or a header. The same
// check of req.ip (400).
export function loginAuditContextOf(
  req: Request,
  accountId: string,
  action: AuditAction,
): AuditContext {
  return contextOf(req, { actorId: accountId, actorRole: 'candidate' }, action);
}
