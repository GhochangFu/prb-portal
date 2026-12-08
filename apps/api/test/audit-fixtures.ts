// Test-only routes of TC-R1-03-46 to -48. POST /test/audit writes 1 application row in drive_a
// with withAudit, with the audit context of the request. They are added to an app only in the
// tests.
import { randomUUID } from 'node:crypto';
import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  Injectable,
  Module,
  Post,
  Req,
  type Type,
  UseGuards,
} from '@nestjs/common';
import { withAudit } from '@prb/audit';
import { IsString } from 'class-validator';
import type { Request } from 'express';
import { type Kysely, sql } from 'kysely';
import { auditContextOf } from '../src/audit/request-audit.js';
import { Public } from '../src/common/public.decorator.js';
import { StaffSession } from '../src/staff/access.decorators.js';

export class AuditTestDto {
  @IsString()
  name!: string;
}

// A guard that sets req.sessionUser to the value, as the login guard of the identity items
// (R1-06, R1-07) will do. The value can be bad on purpose (a test of sessionUserOf).
export function sessionGuard(sessionUser: unknown): Type<CanActivate> {
  @Injectable()
  class SessionGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const req = context.switchToHttp().getRequest<Request & { sessionUser?: unknown }>();
      req.sessionUser = sessionUser;
      return true;
    }
  }
  return SessionGuard;
}

// The variant "with login": a PRB admin.
export const TestSessionGuard = sessionGuard({ id: 'staff-1', role: 'prb_admin' });

// Without a guard: the variant "no login" (no @Public(), no session guard; @StaffSession(), so
// that the route check of the admin group accepts the route).
export function auditTestModule(driveA: Kysely<unknown>, guard?: Type<CanActivate>): Type {
  @Controller('test')
  class AuditTestController {
    @Post('audit')
    async create(
      @Req() req: Request,
      @Body() body: AuditTestDto,
    ): Promise<{ applicationNo: string }> {
      const applicationNo = `T-${randomUUID()}`;
      const context = auditContextOf(req, {
        action: 'application.create',
        objectType: 'application',
      });
      await withAudit(driveA, context, async (trx) => {
        await sql`insert into application (application_no, name)
          values (${applicationNo}, ${body.name})`.execute(trx);
      });
      return { applicationNo };
    }
  }
  if (guard !== undefined) {
    Public()(AuditTestController);
    UseGuards(guard)(AuditTestController);
  } else {
    StaffSession()(AuditTestController);
  }

  @Module({ controllers: [AuditTestController] })
  class AuditTestModule {}
  return AuditTestModule;
}
