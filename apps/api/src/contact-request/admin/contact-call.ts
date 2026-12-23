// The caller of a contact change route of the admin group (R1-105), and the 2 checks that each GET
// or POST route of the task shares.
import { BadRequestException, MethodNotAllowedException } from '@nestjs/common';
import type { AuditContext } from '@prb/audit';
import { requestIdOf } from '@prb/http';
import type { StaffAccount } from '@prb/staff';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../../audit/request-audit.js';
import { staffOf } from '../../staff/request.js';

export interface ContactCall {
  actor: StaffAccount;
  auditOf: (action: AuditAction) => AuditContext;
  requestId: string | null;
}

// The actor is the account that StaffGuard read for this request.
export function callOf(req: Request): ContactCall {
  return {
    actor: staffOf(req).account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

// HEAD on a GET route: 405, before any read (no answer data, no audit event).
export function noHead(req: Request): void {
  if (req.method === 'HEAD') throw new MethodNotAllowedException();
}

// No search text and no contact value in a URL: a query parameter gives 400.
export function noQuery(req: Request): void {
  if (Object.keys(req.query).length > 0) throw new BadRequestException();
}
