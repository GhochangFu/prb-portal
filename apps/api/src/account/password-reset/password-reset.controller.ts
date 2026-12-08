// The password reset routes of the candidate group (design 16, owner answer Q1). They are public:
// a person who resets a password has no session. The OTP request has the bot check (action
// otp_request, design 16.1): after the rules of the body and before requestOtp, so a refused
// request (428) changes no OTP state and no OTP limit. No answer has a mobile number, and the
// answers are the same with and without an account.
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { CodedHttpException, LOGGER, requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { Public } from '../../common/public.decorator.js';
import type { AccountRuntime } from '../account.runtime.js';
import { enforceBotCheck } from '../bot-check.gate.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import {
  PasswordResetCompleteDto,
  PasswordResetOtpDto,
  PasswordResetVerifyDto,
} from './password-reset.dto.js';
import { PasswordResetService, resetLoginOf } from './password-reset.service.js';

export interface ResetOtpAccepted {
  status: 'accepted';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface ResetVerified {
  verified: true;
  verificationToken: string;
}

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
    const login = resetLoginOf(body.login);
    // An error of the gate (Redis) gives the log line of the service and 500.
    await this.resets.guarded(requestIdOf(req), () =>
      enforceBotCheck(this.runtime, this.logger, req, res, 'otp_request', body.botCheck),
    );
    const result = await this.resets.requestOtp(login, req);
    if (result.status === 'limited') {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    return {
      status: 'accepted',
      expiresInSeconds: result.expiresInSeconds,
      resendAfterSeconds: result.resendAfterSeconds,
    };
  }

  @Public()
  @Post('verify')
  @HttpCode(200)
  async verify(@Body() body: PasswordResetVerifyDto, @Req() req: Request): Promise<ResetVerified> {
    const login = resetLoginOf(body.login);
    const result = await this.resets.verifyOtp(login, body.code, req);
    if ('status' in result) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    if (!result.verified) throw new CodedHttpException(422, 'otp_invalid');
    return { verified: true, verificationToken: result.verificationToken };
  }

  @Public()
  @Post('complete')
  @HttpCode(204)
  async complete(@Body() body: PasswordResetCompleteDto, @Req() req: Request): Promise<void> {
    const login = resetLoginOf(body.login);
    await this.resets.complete(
      { login, verificationToken: body.verificationToken, newPassword: body.newPassword },
      req,
    );
  }
}
