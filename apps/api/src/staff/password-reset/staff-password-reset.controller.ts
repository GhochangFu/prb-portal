// The routes of the staff password reset (R1-45, design 16). They are public: a staff member who
// resets a password has no session. StaffGuard already checked req.ip, the Origin of the console
// and the Content-Type. The reset is self-service: no route names an account ID. No answer has an
// e-mail address, a code or a cookie.
import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../../common/public.decorator.js';
import {
  StaffResetCompleteDto,
  StaffResetOtpDto,
  StaffResetVerifyDto,
} from './staff-password-reset.dto.js';
import {
  StaffPasswordResetService,
  type ResetOtpAccepted,
  type ResetVerified,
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

  // The verify of a code: 200 with a verification token, else 422 otp_invalid.
  @Public()
  @Post('verify')
  @HttpCode(200)
  verifyOtp(@Body() body: StaffResetVerifyDto, @Req() req: Request): Promise<ResetVerified> {
    return this.resets.verifyOtp(body.email, body.code, req);
  }

  // The complete: 204 with no cookie. The reset gives no session: the next sign-in still asks the
  // second factor.
  @Public()
  @Post('complete')
  @HttpCode(204)
  complete(@Body() body: StaffResetCompleteDto, @Req() req: Request): Promise<void> {
    return this.resets.complete(
      {
        email: body.email,
        verificationToken: body.verificationToken,
        newPassword: body.newPassword,
      },
      req,
    );
  }
}
