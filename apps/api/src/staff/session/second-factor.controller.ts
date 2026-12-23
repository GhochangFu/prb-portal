// The renew of the second factor of a staff session (R1-105): the console asks for a new TOTP code
// before the create or the cancel of a contact change request. The session and its cookie stay.
// StaffGuard already checked req.ip, the Origin of the console and the Content-Type.
import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { StaffSession } from '../access.decorators.js';
import { StaffSecondFactorService } from './second-factor.service.js';
import { RenewSecondFactorDto } from './staff-session.dto.js';

@Controller('admin/v1/session/second-factor')
export class StaffSecondFactorController {
  constructor(
    @Inject(StaffSecondFactorService) private readonly factors: StaffSecondFactorService,
  ) {}

  @StaffSession()
  @Post('renew')
  @HttpCode(204)
  renew(@Body() body: RenewSecondFactorDto, @Req() req: Request): Promise<void> {
    return this.factors.renew(req, body.code);
  }
}
