// The routes of the queue of the held applications of a drive (R1-68, owner answer OQ10) in the
// admin group, and the decision of a hold (release or cancel, with a reason). Each route needs the permission hold.decide for the drive of the path (a PRB admin
// or a super admin). The drive comes only from the path; the hold ID only from the path (not a
// UUID: 400). The actor is the account that StaffGuard read for this request, and the audit
// context comes from auditContextOf. StaffGuard already checked req.ip, the Origin of the console
// and the Content-Type.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import { HoldDecisionDto, HoldListQueryDto } from './hold.dto.js';
import {
  HoldService,
  type HoldCall,
  type HoldDecisionResult,
  type HoldPage,
  type HoldView,
} from './hold.service.js';

function callOf(req: Request): HoldCall {
  return {
    actor: staffOf(req).account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

@Controller('admin/v1/drives/:driveCode/holds')
export class HoldController {
  constructor(@Inject(HoldService) private readonly holds: HoldService) {}

  @RequirePermission('hold.decide', { kind: 'drive', drive: 'driveCode' })
  @Get()
  list(
    @Param('driveCode') driveCode: string,
    @Query() query: HoldListQueryDto,
    @Req() req: Request,
  ): Promise<HoldPage> {
    return this.holds.list(callOf(req), driveCode, query);
  }

  @RequirePermission('hold.decide', { kind: 'drive', drive: 'driveCode' })
  @Get(':id')
  get(
    @Param('driveCode') driveCode: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<HoldView> {
    return this.holds.get(callOf(req), driveCode, id);
  }

  @RequirePermission('hold.decide', { kind: 'drive', drive: 'driveCode' })
  @Post(':id/decision')
  @HttpCode(200)
  decide(
    @Param('driveCode') driveCode: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: HoldDecisionDto,
    @Req() req: Request,
  ): Promise<HoldDecisionResult> {
    return this.holds.decide(callOf(req), driveCode, id, {
      decision: body.decision as 'release' | 'cancel',
      reason: body.reason,
    });
  }
}
