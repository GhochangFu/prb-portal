// The read routes of the master data (R1-107) in the admin group. Each one needs the permission
// master.read (scope all). The list and the code come only from the path. The actor is the account
// that StaffGuard read for this request, and the audit context comes from auditContextOf.
import { Controller, Get, Inject, Param, Query, Req, Res } from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { MasterList } from '@prb/profile';
import type { Request, Response } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import { MasterListPipe, MasterListQueryDto } from './master-data.dto.js';
import {
  MasterDataService,
  type MasterDataCall,
  type MasterDetailAnswer,
  type MasterPageAnswer,
} from './master-data.service.js';

function callOf(req: Request): MasterDataCall {
  return {
    actor: staffOf(req).account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

@Controller('admin/v1/master-data')
export class MasterDataController {
  constructor(@Inject(MasterDataService) private readonly masters: MasterDataService) {}

  // Before ':list': the path export is not a list.
  @RequirePermission('master.read', { kind: 'all' })
  @Get('export')
  export(@Req() req: Request, @Res() res: Response): Promise<void> {
    return this.masters.export(callOf(req), res);
  }

  @RequirePermission('master.read', { kind: 'all' })
  @Get(':list')
  list(
    @Param('list', MasterListPipe) list: MasterList,
    @Query() query: MasterListQueryDto,
    @Req() req: Request,
  ): Promise<MasterPageAnswer> {
    return this.masters.list(callOf(req), list, query);
  }

  @RequirePermission('master.read', { kind: 'all' })
  @Get(':list/:code')
  get(
    @Param('list', MasterListPipe) list: MasterList,
    @Param('code') code: string,
    @Req() req: Request,
  ): Promise<MasterDetailAnswer> {
    return this.masters.get(callOf(req), list, code);
  }
}
