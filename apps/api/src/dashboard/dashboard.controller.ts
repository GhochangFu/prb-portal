// The dashboard read routes of the admin group (R1-24, design §6.4, §11.2 item 3). The list needs
// a staff session; the service keeps only the drives that dashboard.read allows. The statistics
// need dashboard.read for the drive of the path (StaffGuard checks it before the service runs, so
// a caller without the permission gets 403 for each code, also for a code that is not a drive).
// The drive comes only from the path: a query parameter gives 400.
import { BadRequestException, Controller, Get, Inject, Param, Req } from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission, StaffSession } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import {
  DashboardService,
  type DashboardCall,
  type DrivesBody,
  type StatisticsBody,
} from './dashboard.service.js';

function callOf(req: Request): DashboardCall {
  const staff = staffOf(req);
  return {
    actor: staff.account,
    grants: staff.grants,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

// The browser names no column, no grouping and no other drive.
function noQuery(req: Request): void {
  if (Object.keys(req.query).length > 0) throw new BadRequestException();
}

@Controller('admin/v1/dashboard')
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @StaffSession()
  @Get('drives')
  drives(@Req() req: Request): Promise<DrivesBody> {
    noQuery(req);
    return this.dashboard.drives(callOf(req));
  }

  @RequirePermission('dashboard.read', { kind: 'drive', drive: 'driveCode' })
  @Get('drives/:driveCode/statistics')
  statistics(@Param('driveCode') driveCode: string, @Req() req: Request): Promise<StatisticsBody> {
    noQuery(req);
    return this.dashboard.statistics(callOf(req), driveCode);
  }
}
