// The audit context of a request (design §14). The actor comes only from the login session, the
// IP address from the connection (Express req.ip, with the setting TRUST_PROXY_HOPS), and the
// request ID from the HTTP logger. The body and the headers of the browser never set the actor.
import { isIP } from 'node:net';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { AuditContext } from '@prb/audit';
import type { Request } from 'express';
import { sessionUserOf } from '../common/session-user.js';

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

// Throws UnauthorizedException (401) when the request has no valid session user, and
// BadRequestException (400) when req.ip is not an IP address that PostgreSQL inet accepts. With a
// TRUST_PROXY_HOPS that is too high, req.ip is an X-Forwarded-For entry of the client: a bad
// entry must not give a 500.
export function auditContextOf(req: Request, action: AuditAction): AuditContext {
  const user = sessionUserOf(req);
  if (user === undefined) throw new UnauthorizedException();
  const ip = req.ip;
  // A zone id (fe80::1%eth0) passes isIP, but inet refuses it.
  if (ip === undefined || ip.includes('%') || isIP(ip) === 0) throw new BadRequestException();
  const requestId: unknown = (req as Request & { id?: unknown }).id;
  // The fields after the spread are all the fields of AuditContext that are not in AuditAction,
  // so an action object with more fields cannot set the actor, the address or the request ID.
  return {
    ...action,
    actorId: user.id,
    actorRole: user.role,
    ip,
    device: req.get('user-agent') ?? null,
    requestId: typeof requestId === 'string' ? requestId : null,
  };
}
