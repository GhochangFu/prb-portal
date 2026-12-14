// The routes of the audit log view (R1-28, design §10, §14, §16): 4 GET routes, each with exactly
// 1 permission marker. StaffGuard checks the session and the permission before the service runs.
// The browser names no table, no column, no sort, no host and no database: the filter parser
// reads only the allowed query keys.
import { Controller, Get, Inject, Param, Req, Res } from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import { auditContextOf, type AuditAction } from '../audit/request-audit.js';
import { RequirePermission } from '../staff/access.decorators.js';
import { staffOf } from '../staff/request.js';
import { AuditExportService } from './audit-export.service.js';
import { AuditViewService, type AuditCall } from './audit-view.service.js';

function callOf(req: Request): AuditCall {
  const staff = staffOf(req);
  return {
    actor: staff.account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

function sendJson(res: Response, text: string): void {
  res.status(200).set('Cache-Control', 'no-store').type('application/json').send(text);
}

@Controller('admin/v1/audit')
export class AuditViewController {
  constructor(
    @Inject(AuditViewService) private readonly audit: AuditViewService,
    @Inject(AuditExportService) private readonly exporter: AuditExportService,
  ) {}

  @RequirePermission('audit.read', { kind: 'all' })
  @Get('events')
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    sendJson(res, await this.audit.list(callOf(req), req.query));
  }

  @RequirePermission('audit.read', { kind: 'all' })
  @Get('events/:id')
  async detail(@Req() req: Request, @Param('id') id: string, @Res() res: Response): Promise<void> {
    sendJson(res, await this.audit.detail(callOf(req), id, req.query));
  }

  @RequirePermission('audit.export', { kind: 'all' })
  @Get('export')
  async export(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.exporter.export(callOf(req), req.query, res);
  }

  @RequirePermission('audit.read', { kind: 'all' })
  @Get('chains')
  async chains(@Req() req: Request, @Res() res: Response): Promise<void> {
    sendJson(res, JSON.stringify(await this.audit.chains(callOf(req), req.query)));
  }
}
