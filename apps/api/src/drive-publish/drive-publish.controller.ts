// The routes of the configuration publish in the admin group (R1-29, design §8.3, §8.4, §10, §16).
// The drive list needs a staff session; the service checks the role and keeps only the drives that
// config.read allows (planner decision P6). The other read routes need config.read for the drive
// of the path, the routes that change a state need config.publish for it, and the decision on a
// re-check list needs corrigendum.approve for it (a PRB admin): StaffGuard checks it before the
// service runs. The input checks, in this order: a body key that the route does not
// know, or a value of a wrong type: 400 (ValidationPipe); a query key that the route does not know,
// or a repeated key: 400; a drive code that does not have the form of a drive code: 404
// drive_not_found; a version that does not have the form of a version: 400; then the reason (422).
// The actor is the account that StaffGuard read for this request.
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission, StaffSession } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import {
  ApproveBody,
  ReasonBody,
  RecheckApproveBody,
  noQuery,
  queryOf,
  type CompareBody,
  type DrivesBody,
  type PublishStateBody,
  type RecheckBody,
  type StateBody,
  type VersionBody,
  type VersionListBody,
} from './drive-publish.dto.js';
import { DrivePublishService, type PublishCall } from './drive-publish.service.js';
import { RecheckExportService } from './recheck-export.service.js';

function callOf(req: Request): PublishCall {
  const staff = staffOf(req);
  return {
    actor: staff.account,
    grants: staff.grants,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

@Controller('admin/v1/drives')
export class DrivePublishController {
  constructor(
    @Inject(DrivePublishService) private readonly publish: DrivePublishService,
    @Inject(RecheckExportService) private readonly exports: RecheckExportService,
  ) {}

  @StaffSession()
  @Get()
  drives(@Req() req: Request): Promise<DrivesBody> {
    noQuery(req);
    return this.publish.drives(callOf(req));
  }

  @RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
  @Get(':driveCode/versions')
  versions(@Param('driveCode') driveCode: string, @Req() req: Request): Promise<VersionListBody> {
    noQuery(req);
    return this.publish.versions(callOf(req), driveCode);
  }

  @RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
  @Get(':driveCode/versions/:version')
  version(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Req() req: Request,
  ): Promise<VersionBody> {
    noQuery(req);
    return this.publish.version(callOf(req), driveCode, version);
  }

  @RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
  @Get(':driveCode/compare')
  compare(@Param('driveCode') driveCode: string, @Req() req: Request): Promise<CompareBody> {
    const query = queryOf(req, ['from', 'to']);
    return this.publish.compare(callOf(req), driveCode, query);
  }

  @RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/prepare')
  @HttpCode(200)
  prepare(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: ReasonBody,
    @Req() req: Request,
  ): Promise<StateBody> {
    noQuery(req);
    return this.publish.prepare(callOf(req), driveCode, version, body);
  }

  @RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/approve')
  @HttpCode(200)
  approve(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: ApproveBody,
    @Req() req: Request,
  ): Promise<StateBody> {
    noQuery(req);
    return this.publish.approve(callOf(req), driveCode, version, body);
  }

  @RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/refuse')
  @HttpCode(200)
  refuse(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: ReasonBody,
    @Req() req: Request,
  ): Promise<StateBody> {
    noQuery(req);
    return this.publish.refuse(callOf(req), driveCode, version, body);
  }

  // Route 13 (R1-56): the withdraw of an approved version with a reason.
  @RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/withdraw')
  @HttpCode(200)
  withdraw(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: ReasonBody,
    @Req() req: Request,
  ): Promise<StateBody> {
    noQuery(req);
    return this.publish.withdraw(callOf(req), driveCode, version, body);
  }

  @RequirePermission('config.publish', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/publish')
  @HttpCode(200)
  publishVersion(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: ReasonBody,
    @Req() req: Request,
  ): Promise<PublishStateBody> {
    noQuery(req);
    return this.publish.publish(callOf(req), driveCode, version, body);
  }

  @RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
  @Get(':driveCode/versions/:version/recheck')
  recheck(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Req() req: Request,
  ): Promise<RecheckBody> {
    noQuery(req);
    return this.publish.recheck(callOf(req), driveCode, version);
  }

  // Route 14 (R1-108): 1 of the 3 files of a recorded version for git. The service writes the answer.
  @RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
  @Get(':driveCode/versions/:version/files/:name')
  async file(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Param('name') name: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    noQuery(req);
    await this.publish.file(callOf(req), driveCode, version, name, res);
  }

  // Route 12 (R1-55): the CSV file of 1 full list of the newest re-check list. The service writes
  // the answer (a stream).
  @RequirePermission('config.read', { kind: 'drive', drive: 'driveCode' })
  @Get(':driveCode/versions/:version/recheck/export')
  async recheckExport(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const query = queryOf(req, ['list']);
    await this.exports.stream(callOf(req), driveCode, version, query, res);
  }

  @RequirePermission('corrigendum.approve', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/recheck/approve')
  @HttpCode(200)
  recheckApprove(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: RecheckApproveBody,
    @Req() req: Request,
  ): Promise<StateBody> {
    noQuery(req);
    return this.publish.recheckApprove(callOf(req), driveCode, version, body);
  }

  @RequirePermission('corrigendum.approve', { kind: 'drive', drive: 'driveCode' })
  @Post(':driveCode/versions/:version/recheck/refuse')
  @HttpCode(200)
  recheckRefuse(
    @Param('driveCode') driveCode: string,
    @Param('version') version: string,
    @Body() body: ReasonBody,
    @Req() req: Request,
  ): Promise<StateBody> {
    noQuery(req);
    return this.publish.recheckRefuse(callOf(req), driveCode, version, body);
  }
}
