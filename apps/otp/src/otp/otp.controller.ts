// The public OTP routes of the OTP service (design 5.2, 7, 16; owner decision O1). A person who
// registers or resets a password has no session, so the routes are public (open point O8). Their
// checks on the server are the strict body, the 2 public purposes, the bot check of the request
// (R1-06, design 16.1) and the limits in Redis. No log line has the body, the code, the full
// recipient, the device ID or the solution of a challenge.
import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  InternalServerErrorException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { DEVICE_COOKIE, enforceBotCheck } from '@prb/bot-check';
import { CodedHttpException, LOGGER, clientIpOf, cookieValue, requestIdOf } from '@prb/http';
import { NotifyError, maskRecipient, normalizeRecipient } from '@prb/notify';
import type { Channel } from '@prb/notify';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { OtpRequestDto, OtpVerifyDto } from './otp.dto.js';
import { OtpRuntimeService } from './otp.runtime.js';

export interface OtpAccepted {
  status: 'accepted';
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface OtpVerified {
  verified: true;
  verificationToken: string;
}

// The fields of an error for a log line: its name, and its code when the code is a string (for
// example ECONNREFUSED). Never the message: it can hold a URL.
function errorFields(error: unknown): { errorName: string; errorCode?: string } {
  const name = error instanceof Error ? error.name : typeof error;
  const code: unknown =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return { errorName: name, ...(typeof code === 'string' ? { errorCode: code } : {}) };
}

// The masked normal form of the recipient. A recipient that the rules of @prb/notify refuse gives
// 400, before the bot check counts the request (pre-flight ruling S2, planner decision P10).
function maskedRecipientOf(channel: Channel, recipient: string): string {
  try {
    return maskRecipient(channel, normalizeRecipient(channel, recipient));
  } catch (error) {
    if (error instanceof NotifyError) throw new BadRequestException();
    throw error;
  }
}

@Controller('candidate/v1/otp')
export class OtpController {
  constructor(
    @Inject(OtpRuntimeService) private readonly otp: OtpRuntimeService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Post('request')
  @HttpCode(202)
  async request(
    @Body() body: OtpRequestDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OtpAccepted> {
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    const { purpose, channel, recipient, botCheck } = body;
    const recipientMasked = maskedRecipientOf(channel, recipient);
    let result;
    try {
      // The bot check is before requestOtp: a refused request (428) changes no OTP state and no
      // OTP limit.
      await enforceBotCheck(
        this.otp.botCheck,
        {
          action: 'otp_request',
          ip,
          deviceId: cookieValue(req.headers.cookie, DEVICE_COOKIE),
          solution: botCheck,
        },
        {
          requestId,
          logger: this.logger,
          setCookie: (text) => res.setHeader('Set-Cookie', text),
        },
      );
      result = await this.otp.service.requestOtp({ purpose, channel, recipient, ip });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof NotifyError) throw new BadRequestException();
      this.logger.error(
        { event: 'otp_request_failed', ...errorFields(error), requestId },
        'otp request failed',
      );
      throw new InternalServerErrorException();
    }
    const fields = { event: 'otp_request', purpose, channel, recipientMasked, ip };
    if (result.status === 'limited') {
      this.logger.info({ ...fields, result: 'limited', requestId }, 'otp request');
      // A limited reset gives the answer of an accepted reset (R1-122), as the reset route of the
      // candidate group does (R1-06, owner answer Q17). No message goes out.
      if (purpose === 'password_reset') {
        const { otpTtlSeconds, resendCooldownSeconds } = this.otp.config;
        return {
          status: 'accepted',
          expiresInSeconds: otpTtlSeconds,
          resendAfterSeconds: resendCooldownSeconds,
        };
      }
      // The limit of the day has its own code: the portal then names the helpdesk (R1-122).
      const code = result.dayLimit ? 'daily_limit_reached' : 'too_many_requests';
      throw new CodedHttpException(429, code, { retryAfterSeconds: result.retryAfterSeconds });
    }
    this.logger.info({ ...fields, result: 'accepted', requestId }, 'otp request');
    return {
      status: 'accepted',
      expiresInSeconds: result.expiresInSeconds,
      resendAfterSeconds: result.resendAfterSeconds,
    };
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Body() body: OtpVerifyDto, @Req() req: Request): Promise<OtpVerified> {
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    const { purpose, channel, recipient, code } = body;
    let result;
    try {
      result = await this.otp.service.verifyOtp({ purpose, channel, recipient, code, ip });
    } catch (error) {
      if (error instanceof NotifyError) throw new BadRequestException();
      this.logger.error(
        { event: 'otp_verify_failed', ...errorFields(error), requestId },
        'otp verify failed',
      );
      throw new InternalServerErrorException();
    }
    // verifyOtp accepted the recipient, so its normal form exists.
    const fields = {
      event: 'otp_verify',
      purpose,
      channel,
      recipientMasked: maskRecipient(channel, normalizeRecipient(channel, recipient)),
      ip,
    };
    if ('status' in result) {
      this.logger.info({ ...fields, result: 'limited', requestId }, 'otp verify');
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    if (!result.verified) {
      this.logger.info({ ...fields, result: 'invalid', requestId }, 'otp verify');
      throw new CodedHttpException(422, 'otp_invalid');
    }
    // No log line has the token.
    this.logger.info({ ...fields, result: 'verified', requestId }, 'otp verify');
    return { verified: true, verificationToken: result.verificationToken };
  }
}
