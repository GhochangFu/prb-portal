// The management routes of the staff accounts (R1-07, and the login unlock of R1-46): only with the
// permission staff.manage (super_admin). The target ID comes only from the path (not a UUID: 400). The actor is the
// account that StaffGuard read for this request, and the audit context comes from auditContextOf.
// StaffGuard already checked req.ip, the Origin of the console and the Content-Type.
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  type ArgumentMetadata,
} from '@nestjs/common';
import { requestIdOf } from '@prb/http';
import type { StaffStatus } from '@prb/staff';
import type { Request } from 'express';
import { auditContextOf, type AuditAction } from '../../audit/request-audit.js';
import { RequirePermission } from '../access.decorators.js';
import { staffOf } from '../request.js';
import { CreateStaffDto, GrantDto, ReasonDto, StaffRoleDto } from './staff-admin.dto.js';
import {
  StaffAdminService,
  type AdminCall,
  type StaffDetailView,
  type StaffView,
} from './staff-admin.service.js';

function callOf(req: Request): AdminCall {
  return {
    actor: staffOf(req).account,
    auditOf: (action: AuditAction) => auditContextOf(req, action),
    requestId: requestIdOf(req),
  };
}

// The UUID of a path as PostgreSQL stores it (small letters, R1-112). ParseUUIDPipe also accepts
// capital letters; the own-account check, the Redis keys, the audit events and the log lines of the
// service need the stored form. Use this pipe for each ID in a path of this controller.
class StoredUuidPipe extends ParseUUIDPipe {
  override async transform(value: string, metadata: ArgumentMetadata): Promise<string> {
    await super.transform(value, metadata); // not a UUID: 400
    return value.toLowerCase();
  }
}

@Controller('admin/v1/staff')
export class StaffAdminController {
  constructor(@Inject(StaffAdminService) private readonly admin: StaffAdminService) {}

  @RequirePermission('staff.manage', { kind: 'all' })
  @Get()
  list(@Req() req: Request): Promise<StaffView[]> {
    return this.admin.list(callOf(req));
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Get(':id')
  get(
    @Param('id', new StoredUuidPipe()) id: string,
    @Req() req: Request,
  ): Promise<StaffDetailView> {
    return this.admin.get(callOf(req), id);
  }

  // The answer is the only place of the first password (no-store: noStore of app.factory.ts).
  @RequirePermission('staff.manage', { kind: 'all' })
  @Post()
  @HttpCode(201)
  create(
    @Body() body: CreateStaffDto,
    @Req() req: Request,
  ): Promise<{ id: string; initialPassword: string; firstPasswordExpiresAt: string }> {
    return this.admin.create(callOf(req), body);
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Post(':id/disable')
  @HttpCode(200)
  disable(
    @Param('id', new StoredUuidPipe()) id: string,
    @Body() body: ReasonDto,
    @Req() req: Request,
  ): Promise<{ status: StaffStatus }> {
    return this.admin.setStatus(callOf(req), id, 'disabled', body.reason);
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Post(':id/enable')
  @HttpCode(200)
  enable(
    @Param('id', new StoredUuidPipe()) id: string,
    @Body() body: ReasonDto,
    @Req() req: Request,
  ): Promise<{ status: StaffStatus }> {
    return this.admin.setStatus(callOf(req), id, 'active', body.reason);
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Put(':id/role')
  @HttpCode(200)
  async role(
    @Param('id', new StoredUuidPipe()) id: string,
    @Body() body: StaffRoleDto,
    @Req() req: Request,
  ): Promise<{ role: string }> {
    await this.admin.changeRole(callOf(req), id, body.role, body.reason);
    return { role: body.role };
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Post(':id/permissions')
  @HttpCode(201)
  grant(
    @Param('id', new StoredUuidPipe()) id: string,
    @Body() body: GrantDto,
    @Req() req: Request,
  ): Promise<{ grantId: string }> {
    return this.admin.grant(callOf(req), id, body);
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Delete(':id/permissions/:grantId')
  @HttpCode(204)
  revoke(
    @Param('id', new StoredUuidPipe()) id: string,
    @Param('grantId', new StoredUuidPipe()) grantId: string,
    @Body() body: ReasonDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.admin.revoke(callOf(req), id, grantId, body.reason);
  }

  @RequirePermission('staff.manage', { kind: 'all' })
  @Post(':id/totp-reset')
  @HttpCode(204)
  resetTotp(
    @Param('id', new StoredUuidPipe()) id: string,
    @Body() body: ReasonDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.admin.resetTotp(callOf(req), id, body.reason);
  }

  // The login unlock (R1-46): 204, or 409 no_change when no count and no lock is there.
  @RequirePermission('staff.manage', { kind: 'all' })
  @Post(':id/login-unlock')
  @HttpCode(204)
  loginUnlock(
    @Param('id', new StoredUuidPipe()) id: string,
    @Body() body: ReasonDto,
    @Req() req: Request,
  ): Promise<void> {
    return this.admin.loginUnlock(callOf(req), id, body.reason);
  }
}
