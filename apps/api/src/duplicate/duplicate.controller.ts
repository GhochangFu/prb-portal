// The routes of the duplicate queue (R1-08) in the admin group. The 2 read routes need the
// permission duplicate.read (R1-26: a prb_admin, or a prb_user with a grant of duplicate.check);
// the decision needs duplicate.check (scope all). The unlink route (R1-50) needs the permission duplicate.unlink
// (scope all). The entry ID comes only from the path (not a UUID: 400). The actor is the account
// that StaffGuard read for this request, and the audit context comes from auditContextOf.
// StaffGuard already checked req.ip, the Origin of the console and the Content-Type.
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
import type { DuplicateDecision } from '@prb/duplicates';
import { requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import { DecisionDto, ListQueryDto, UnlinkDto } from './duplicate.dto.js';
import {
  DuplicateService,
  type DecisionResult,
  type DuplicateCall,
  type EntryView,
  type QueuePage,
  type UnlinkAnswer,
} from './duplicate.service.js';

function callOf(req: Request): DuplicateCall {
  return {
    actor: staffOf(req).account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

@Controller('admin/v1/duplicates')
export class DuplicateController {
  constructor(@Inject(DuplicateService) private readonly duplicates: DuplicateService) {}

  @RequirePermission('duplicate.read', { kind: 'all' })
  @Get()
  list(@Query() query: ListQueryDto, @Req() req: Request): Promise<QueuePage> {
    return this.duplicates.list(callOf(req), query);
  }

  @RequirePermission('duplicate.read', { kind: 'all' })
  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: Request): Promise<EntryView> {
    return this.duplicates.get(callOf(req), id);
  }

  @RequirePermission('duplicate.check', { kind: 'all' })
  @Post(':id/decision')
  @HttpCode(200)
  decide(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: DecisionDto,
    @Req() req: Request,
  ): Promise<DecisionResult> {
    return this.duplicates.decide(callOf(req), id, {
      decision: body.decision as DuplicateDecision,
      reason: body.reason,
    });
  }

  @RequirePermission('duplicate.unlink', { kind: 'all' })
  @Post(':id/unlink')
  @HttpCode(200)
  unlink(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UnlinkDto,
    @Req() req: Request,
  ): Promise<UnlinkAnswer> {
    return this.duplicates.unlink(callOf(req), id, {
      reasonCode: body.reasonCode,
      reason: body.reason,
    });
  }
}
