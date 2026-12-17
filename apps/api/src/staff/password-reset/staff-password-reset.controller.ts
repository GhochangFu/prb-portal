// The routes of the staff password reset (R1-45, design 16). They are public: a staff member who
// resets a password has no session. StaffGuard already checked req.ip, the Origin of the console
// and the Content-Type. The reset is self-service: no route names an account ID. No answer has an
// e-mail address, a code or a cookie.
import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../../common/public.decorator.js';
import { StaffResetOtpDto } from './staff-password-reset.dto.js';
import {
  StaffPasswordResetService,
  type ResetOtpAccepted,
} from './staff-password-reset.service.js';

@Controller('admin/v1/password-reset')
export class StaffPasswordResetController {
  constructor(
    @Inject(StaffPasswordResetService) private readonly resets: StaffPasswordResetService,
  ) {}

  // The request of a code: the same answer ACC for each e-mail that the limit allows.
  @Public()
  @Post('otp')
  @HttpCode(202)
  requestOtp(@Body() body: StaffResetOtpDto, @Req() req: Request): Promise<ResetOtpAccepted> {
    return this.resets.requestOtp(body.email, req);
  }
}
