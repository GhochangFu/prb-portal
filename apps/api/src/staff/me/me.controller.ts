// The routes of the own account (R1-07). GET /admin/v1/me: the own account and the own active
// grants, from the state that StaffGuard read from PostgreSQL for this request. The answer has no
// hash, no secret and no grant of another account. PUT /admin/v1/me/password: the password change
// (also of the first password); the answer is 204 with the cookie of the new session token and the
// cookie of the new trust of the device (R1-70), or with a cleared cookie when the rotation was
// refused or failed. The service gets only the checked token of the trust cookie. An account that must change its
// password can use the 2 routes. StaffGuard already checked req.ip, the Origin of the console and
// the Content-Type.
import { Body, Controller, Get, HttpCode, Inject, Put, Req, Res } from '@nestjs/common';
import { clientIpOf, cookieText, requestIdOf } from '@prb/http';
import type { StaffRole } from '@prb/staff';
import type { Request, Response } from 'express';
import { auditContextOf, type AuditAction } from '../../audit/request-audit.js';
import { StaffSession } from '../access.decorators.js';
import { staffOf } from '../request.js';
import { appendTrustCookie, trustOf } from '../session/staff-session.controller.js';
import { STAFF_SESSION_COOKIE } from '../session/staff-session.store.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { StaffPasswordDto } from './password.dto.js';
import { StaffChangeCommittedError, StaffPasswordService } from './password.service.js';

export interface MePermission {
  code: string;
  driveCode: string | null; // null: a grant with no drive (duplicate.check, R1-08)
  boardCode: string | null;
  venueCode: string | null;
}

export interface MeBody {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  passwordMustChange: boolean;
  permissions: MePermission[]; // in the order of granted_at
}

@Controller('admin/v1/me')
export class MeController {
  constructor(
    @Inject(StaffPasswordService) private readonly passwords: StaffPasswordService,
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
  ) {}

  @StaffSession({ whenPasswordMustChange: true })
  @Get()
  me(@Req() req: Request): MeBody {
    const { account, grants } = staffOf(req);
    return {
      id: account.id,
      email: account.email,
      name: account.name,
      role: account.role,
      passwordMustChange: account.passwordMustChange,
      permissions: grants.map((grant) => ({
        code: grant.code,
        driveCode: grant.driveCode,
        boardCode: grant.boardCode,
        venueCode: grant.venueCode,
      })),
    };
  }

  @StaffSession({ whenPasswordMustChange: true })
  @Put('password')
  @HttpCode(204)
  async changePassword(
    @Body() body: StaffPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { config } = this.runtime;
    const cleared = cookieText(STAFF_SESSION_COOKIE, '', { maxAgeSeconds: 0 });
    let result: Awaited<ReturnType<StaffPasswordService['change']>>;
    try {
      result = await this.passwords.change({
        state: staffOf(req),
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        ...trustOf(req, config.sessionHmacKey),
        auditOf: (action: AuditAction) => auditContextOf(req, action),
        requestId: requestIdOf(req),
        ip: clientIpOf(req),
      });
    } catch (error) {
      // A 500 after the committed change whose session did not rotate also clears the cookie.
      if (error instanceof StaffChangeCommittedError && error.clearSession) {
        res.append('Set-Cookie', cleared);
      }
      throw error;
    }
    res.append(
      'Set-Cookie',
      result === 'clear' ? cleared : cookieText(STAFF_SESSION_COOKIE, result.token),
    );
    if (result !== 'clear') appendTrustCookie(res, result.trustValue, config.loginTrustSeconds);
  }
}
