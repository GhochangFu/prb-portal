// The staff state of a request of the admin group, which StaffGuard found (R1-07). The body, the
// headers and the cookies of the caller never set it: only StaffGuard sets it, after the session
// store or the pending store found the token, and after it read the account and the grants from
// PostgreSQL for this request.
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { isAuditIp, type AuditContext } from '@prb/audit';
import { requestIdOf } from '@prb/http';
import type { StaffAccount, StaffGrant } from '@prb/staff';
import type { Request } from 'express';
import type { AuditAction } from '../audit/request-audit.js';
import type { PendingRecord } from './session/pending.store.js';
import type { StaffSessionRecord } from './session/staff-session.store.js';

export interface StaffRequestState {
  account: StaffAccount; // read from PostgreSQL for this request
  grants: StaffGrant[]; // the active grants, read for this request
  session: { token: string; record: StaffSessionRecord };
}

export interface PendingState {
  token: string;
  record: PendingRecord;
}

type StaffFields = Request & {
  sessionUser?: unknown;
  staffState?: StaffRequestState;
  staffPending?: PendingState;
};

// Called only by StaffGuard. The session user has the role of the account row, so that
// auditContextOf of audit/request-audit.ts gives the actor of the account.
export function attachStaff(req: Request, state: StaffRequestState): void {
  const target = req as StaffFields;
  target.sessionUser = { id: state.account.id, role: state.account.role };
  target.staffState = state;
}

// Called only by StaffGuard.
export function attachPending(req: Request, pending: PendingState): void {
  (req as StaffFields).staffPending = pending;
}

// The staff state of the request. Throws UnauthorizedException (401) when StaffGuard set none.
export function staffOf(req: Request): StaffRequestState {
  const state = (req as StaffFields).staffState;
  if (state === undefined) throw new UnauthorizedException();
  return state;
}

// The pending login of the request. Throws UnauthorizedException (401) when StaffGuard set none.
export function pendingOf(req: Request): PendingState {
  const pending = (req as StaffFields).staffPending;
  if (pending === undefined) throw new UnauthorizedException();
  return pending;
}

// The context of a write for the own login before a session exists. account comes from the store
// row of the pending state, never from the body or a header. Throws BadRequestException (400) for
// a req.ip that PostgreSQL inet does not accept.
export function staffLoginAuditContextOf(
  req: Request,
  account: Pick<StaffAccount, 'id' | 'role'>,
  action: AuditAction,
): AuditContext {
  const ip = req.ip;
  if (ip === undefined || !isAuditIp(ip)) throw new BadRequestException();
  return {
    ...action,
    actorId: account.id,
    actorRole: account.role,
    ip,
    device: req.get('user-agent') ?? null,
    requestId: requestIdOf(req),
  };
}
