// The routes of the staff lock of a candidate account (R1-116) in the admin group: the state, the
// lock and the unlock. Each route needs the permission candidate.account_lock for all drives, which
// only a super admin has. The reason is only in a POST body (never in a URL or a log line). The
// actor is the account that StaffGuard read for this request. StaffGuard already checked req.ip, the
// Origin of the console and the Content-Type.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { callOf, noHead, noQuery } from '../contact-request/admin/contact-call.js';
import { cancelInputOf } from '../contact-request/admin/contact-request.dto.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { CandidateLockService, type LockState } from './candidate-lock.service.js';

@Controller('admin/v1/candidate-locks')
export class CandidateLockController {
  constructor(@Inject(CandidateLockService) private readonly locks: CandidateLockService) {}

  @RequirePermission('candidate.account_lock', { kind: 'all' })
  @Get(':candidateId')
  read(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
    @Req() req: Request,
  ): Promise<LockState> {
    noHead(req);
    noQuery(req);
    return this.locks.read(callOf(req), candidateId.toLowerCase());
  }

  // The body has only the reason, with the rules of the cancel of a contact change request.
  @RequirePermission('candidate.account_lock', { kind: 'all' })
  @Post(':candidateId/lock')
  @HttpCode(204)
  lock(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<void> {
    noQuery(req);
    return this.locks.lock(callOf(req), candidateId.toLowerCase(), cancelInputOf(body).reason);
  }

  @RequirePermission('candidate.account_lock', { kind: 'all' })
  @Post(':candidateId/unlock')
  @HttpCode(204)
  unlock(
    @Param('candidateId', new ParseUUIDPipe()) candidateId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<void> {
    noQuery(req);
    return this.locks.unlock(callOf(req), candidateId.toLowerCase(), cancelInputOf(body).reason);
  }
}
