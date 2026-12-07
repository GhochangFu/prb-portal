// The public OTP routes of the OTP service (design 5.2, 7, 16; owner decision O1). A person who
// registers or resets a password has no session, so the routes are public (open point O8). Their
// checks on the server are the strict body, the 2 public purposes and the limits in Redis. No log
// line has the body, the code or the full recipient.
import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  InternalServerErrorException,
  Post,
  Req,
} from '@nestjs/common';
import { CodedHttpException, LOGGER } from '@prb/http';
import { NotifyError, maskRecipient, normalizeRecipient } from '@prb/notify';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { clientIpOf } from './client-ip.js';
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

function requestIdOf(req: Request): string | null {
  const id: unknown = (req as Request & { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

@Controller('candidate/v1/otp')
export class OtpController {
  constructor(
    @Inject(OtpRuntimeService) private readonly otp: OtpRuntimeService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Post('request')
  @HttpCode(202)
  async request(@Body() body: OtpRequestDto, @Req() req: Request): Promise<OtpAccepted> {
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    const { purpose, channel, recipient } = body;
    let result;
    try {
      result = await this.otp.service.requestOtp({ purpose, channel, recipient, ip });
    } catch (error) {
      if (error instanceof NotifyError) throw new BadRequestException();
      this.logger.error(
        { event: 'otp_request_failed', ...errorFields(error), requestId },
        'otp request failed',
      );
      throw new InternalServerErrorException();
    }
    // requestOtp accepted the recipient, so its normal form exists.
    const fields = {
      event: 'otp_request',
      purpose,
      channel,
      recipientMasked: maskRecipient(channel, normalizeRecipient(channel, recipient)),
      ip,
    };
    if (result.status === 'limited') {
      this.logger.info({ ...fields, result: 'limited', requestId }, 'otp request');
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: result.retryAfterSeconds,
      });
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
