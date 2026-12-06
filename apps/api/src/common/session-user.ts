// The user of the login session of a request. The identity items (R1-06, R1-07) set
// req.sessionUser in the login guard. The browser never sets it: it is not a header, a cookie
// value or a field of the body.
import type { ActorRole } from '@prb/audit';
import type { Request } from 'express';

export type SessionRole = Exclude<ActorRole, 'anonymous' | 'system'>;

export interface SessionUser {
  id: string;
  role: SessionRole;
}

// The roles of a user with a login. 'anonymous' and 'system' are not users with a login.
const SESSION_ROLES: Record<SessionRole, true> = {
  candidate: true,
  prb_user: true,
  prb_admin: true,
  super_admin: true,
  vle_operator: true,
};

function isSessionRole(value: unknown): value is SessionRole {
  return typeof value === 'string' && Object.hasOwn(SESSION_ROLES, value);
}

// The session user, or undefined when the request has none or the value is not a valid user
// (checked at run time: a non-empty text id and one of the 5 roles).
export function sessionUserOf(req: Request): SessionUser | undefined {
  const value = (req as Request & { sessionUser?: unknown }).sessionUser;
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, role } = value as { id?: unknown; role?: unknown };
  if (typeof id !== 'string' || id === '' || !isSessionRole(role)) return undefined;
  return { id, role };
}
