// The routes of the configuration drafts (R1-108) in the admin group. The marker is
// @StaffSession(): the config codes have only the scope drive, and a new drive has no row in the
// drive list. The service checks the role (planner decision P2). The actor is the account that
// StaffGuard read for this request, and the audit context comes from auditContextOf.
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { StaffSession } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import { requireRecentFactor } from '../staff/session/recent-factor.store.js';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import {
  AcceptResultsDto,
  CancelSendDto,
  DiscardDraftDto,
  DraftIdPipe,
  NextVersionDto,
  SaveBasicDto,
  SaveSeatMatrixDto,
  SendDraftDto,
  StartDraftDto,
  type DraftBody,
  type DraftCheckBody,
  type DraftListBody,
  type DraftMatrixBody,
  type DraftResultsBody,
} from './drive-draft.dto.js';
import { DriveDraftService, type DraftCall } from './drive-draft.service.js';

function callOf(req: Request): DraftCall {
  return {
    actor: staffOf(req).account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
    requireRecentFactor: (runtime: StaffRuntime) => requireRecentFactor(runtime, req),
  };
}

@Controller('admin/v1/drive-drafts')
export class DriveDraftController {
  constructor(@Inject(DriveDraftService) private readonly drafts: DriveDraftService) {}

  @StaffSession()
  @Get()
  list(@Req() req: Request): Promise<DraftListBody> {
    return this.drafts.list(callOf(req));
  }

  @StaffSession()
  @Get(':id')
  get(@Param('id', DraftIdPipe) id: string, @Req() req: Request): Promise<DraftBody> {
    return this.drafts.get(callOf(req), id);
  }

  // A GET: it changes no data, and a page read has no Origin (planner decision P3).
  @StaffSession()
  @Get(':id/check')
  check(@Param('id', DraftIdPipe) id: string, @Req() req: Request): Promise<DraftCheckBody> {
    return this.drafts.check(callOf(req), id);
  }

  // The test candidates with another result than the stored one, each with the old and new value.
  @StaffSession()
  @Get(':id/results')
  results(@Param('id', DraftIdPipe) id: string, @Req() req: Request): Promise<DraftResultsBody> {
    return this.drafts.results(callOf(req), id);
  }

  @StaffSession()
  @Get(':id/seat-matrix')
  seatMatrix(@Param('id', DraftIdPipe) id: string, @Req() req: Request): Promise<DraftMatrixBody> {
    return this.drafts.seatMatrix(callOf(req), id);
  }

  @StaffSession()
  @Post()
  start(@Body() body: StartDraftDto, @Req() req: Request): Promise<DraftBody> {
    return this.drafts.start(callOf(req), body);
  }

  // 1 part of the basic data. The other parts of the configuration are read only.
  @StaffSession()
  @Post(':id/basic')
  @HttpCode(200)
  save(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: SaveBasicDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.save(callOf(req), id, body);
  }

  // The whole seat matrix. seatMatrixBody reads the body: its limit is 512 KiB.
  @StaffSession()
  @Post(':id/seat-matrix')
  @HttpCode(200)
  saveMatrix(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: SaveSeatMatrixDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.saveMatrix(callOf(req), id, body);
  }

  // The new results of the named candidates become the expected results.
  @StaffSession()
  @Post(':id/results/accept')
  @HttpCode(200)
  accept(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: AcceptResultsDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.accept(callOf(req), id, body);
  }

  // The checked draft goes to the process that records it. The service needs a new second factor.
  @StaffSession()
  @Post(':id/send')
  @HttpCode(200)
  send(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: SendDraftDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.send(callOf(req), id, body);
  }

  // Only a request that waits. The draft is open again.
  @StaffSession()
  @Post(':id/send/cancel')
  @HttpCode(200)
  cancelSend(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: CancelSendDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.cancelSend(callOf(req), id, body);
  }

  // The drive got the version of the draft in another way.
  @StaffSession()
  @Post(':id/next-version')
  @HttpCode(200)
  nextVersion(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: NextVersionDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.nextVersion(callOf(req), id, body);
  }

  // The draft gets the state discarded. No row is deleted.
  @StaffSession()
  @Post(':id/discard')
  @HttpCode(200)
  discard(
    @Param('id', DraftIdPipe) id: string,
    @Body() body: DiscardDraftDto,
    @Req() req: Request,
  ): Promise<DraftBody> {
    return this.drafts.discard(callOf(req), id, body);
  }
}
