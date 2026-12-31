// The password reset routes of the candidate group (design 16, owner answer Q1). They are public:
// a person who resets a password has no session. The OTP request has the bot check (action
// otp_request, design 16.1): after the rules of the body and before requestOtp, so a refused
// request (428) changes no OTP state and no OTP limit. No answer has a mobile number, and the
// answers are the same with and without an account, and under and above a limit of R1-05 (owner
// answer Q17).
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { LOGGER, requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { Public } from '../../common/public.decorator.js';
import type { AccountRuntime } from '../account.runtime.js';
import { enforceBotCheck } from '../bot-check.gate.js';
import { parseLoginInput } from '../login-input.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import {
  PasswordResetCompleteDto,
  PasswordResetOtpDto,
  PasswordResetVerifyDto,
} from './password-reset.dto.js';
import {
  PasswordResetService,
  type ResetOtpAccepted,
  type ResetVerified,
} from './password-reset.service.js';

@Controller('candidate/v1/password-reset')
export class PasswordResetController {
  constructor(
    @Inject(PasswordResetService) private readonly resets: PasswordResetService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Public()
  @Post('otp')
  @HttpCode(202)
  async otp(
    @Body() body: PasswordResetOtpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResetOtpAccepted> {
    const login = parseLoginInput(body.login);
    // An error of the gate (Redis) gives the log line of the service and 500.
    await this.resets.guarded(requestIdOf(req), () =>
      enforceBotCheck(this.runtime, this.logger, req, res, 'otp_request', body.botCheck),
    );
    return this.resets.requestOtp(login, req);
  }

  @Public()
  @Post('verify')
  @HttpCode(200)
  async verify(@Body() body: PasswordResetVerifyDto, @Req() req: Request): Promise<ResetVerified> {
    const login = parseLoginInput(body.login);
    return this.resets.verifyOtp({ login, dateOfBirth: body.dateOfBirth, code: body.code }, req);
  }

  @Public()
  @Post('complete')
  @HttpCode(204)
  async complete(@Body() body: PasswordResetCompleteDto, @Req() req: Request): Promise<void> {
    const login = parseLoginInput(body.login);
    await this.resets.complete(
      {
        login,
        dateOfBirth: body.dateOfBirth,
        verificationToken: body.verificationToken,
        newPassword: body.newPassword,
      },
      req,
    );
  }
}
