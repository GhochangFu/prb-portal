// GET /admin/v1/me (R1-07): the own account and the own active grants, from the state that
// StaffGuard read from PostgreSQL for this request. An account that must change its password can
// use it. The answer has no hash, no secret and no grant of another account.
import { Controller, Get, Req } from '@nestjs/common';
import type { StaffRole } from '@prb/staff';
import type { Request } from 'express';
import { StaffSession } from '../access.decorators.js';
import { staffOf } from '../request.js';

export interface MePermission {
  code: string;
  driveCode: string;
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
}
