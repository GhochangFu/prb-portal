// The routes of the master data (R1-107) in the admin group. A read needs the permission
// master.read, and a change needs master.manage (scope all). The list and the code come only from the path. The actor is the account
// that StaffGuard read for this request, and the audit context comes from auditContextOf.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { MasterList } from '@prb/profile';
import type { Request, Response } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import type { MasterDataCall } from './guarded.js';
import { MasterDataChangeService, type MasterChangeAnswer } from './master-data-change.service.js';
import {
  ActiveMasterDto,
  AddMasterDto,
  MasterListPipe,
  MasterListQueryDto,
  RenameMasterDto,
  UnitMasterDto,
} from './master-data.dto.js';
import {
  MasterDataService,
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
  constructor(
    @Inject(MasterDataService) private readonly masters: MasterDataService,
    @Inject(MasterDataChangeService) private readonly changes: MasterDataChangeService,
  ) {}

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

  @RequirePermission('master.manage', { kind: 'all' })
  @Post(':list')
  add(
    @Param('list', MasterListPipe) list: MasterList,
    @Body() body: AddMasterDto,
    @Req() req: Request,
  ): Promise<MasterChangeAnswer> {
    return this.changes.add(callOf(req), list, body);
  }

  @RequirePermission('master.manage', { kind: 'all' })
  @Post(':list/:code/names')
  @HttpCode(200)
  rename(
    @Param('list', MasterListPipe) list: MasterList,
    @Param('code') code: string,
    @Body() body: RenameMasterDto,
    @Req() req: Request,
  ): Promise<MasterChangeAnswer> {
    return this.changes.rename(callOf(req), list, code, body);
  }

  @RequirePermission('master.manage', { kind: 'all' })
  @Post(':list/:code/active')
  @HttpCode(200)
  setActive(
    @Param('list', MasterListPipe) list: MasterList,
    @Param('code') code: string,
    @Body() body: ActiveMasterDto,
    @Req() req: Request,
  ): Promise<MasterChangeAnswer> {
    return this.changes.setActive(callOf(req), list, code, body);
  }

  // Only a police station has a commissionerate: the same path of another list has no route.
  @RequirePermission('master.manage', { kind: 'all' })
  @Post('police-stations/:code/unit')
  @HttpCode(200)
  setUnit(
    @Param('code') code: string,
    @Body() body: UnitMasterDto,
    @Req() req: Request,
  ): Promise<MasterChangeAnswer> {
    return this.changes.setUnit(callOf(req), code, body);
  }
}
