// The enrolment routes of the admin group (R1-07): the start (the secret, 1 time) and the verify of
// the first code (the recovery codes, 1 time, and the session). Both need the pending cookie of
// step 1. The verify also sets the cookie of a new trust of the device (R1-70). StaffGuard already
// checked req.ip, the Origin of the console and the Content-Type.
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { cookieText } from '@prb/http';
import type { Request, Response } from 'express';
import { StaffPending } from '../access.decorators.js';
import { pendingOf } from '../request.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import { EnrolmentService } from './enrolment.service.js';
import { appendTrustCookie, contextOf, previousOf, trustOf } from './staff-session.controller.js';
import { EnrolVerifyDto } from './staff-session.dto.js';
import { STAFF_PENDING_COOKIE, STAFF_SESSION_COOKIE } from './staff-session.store.js';

@Controller('admin/v1/session/enrol')
export class EnrolmentController {
  constructor(
    @Inject(EnrolmentService) private readonly enrolments: EnrolmentService,
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
  ) {}

  // No body. The answer has the secret and its otpauth URI.
  @StaffPending()
  @Post()
  @HttpCode(200)
  start(@Req() req: Request): Promise<{ secret: string; otpauthUri: string }> {
    return this.enrolments.start({ pending: pendingOf(req), ...contextOf(req) });
  }

  // The answer has the recovery codes, sets the session cookie (no Max-Age), clears the pending
  // cookie and sets the trust cookie.
  @StaffPending()
  @Post('verify')
  @HttpCode(200)
  async verify(
    @Body() body: EnrolVerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ recoveryCodes: string[] }> {
    const result = await this.enrolments.verify({
      pending: pendingOf(req),
      code: body.code,
      ...previousOf(req),
      ...trustOf(req, this.runtime.config.sessionHmacKey),
      ...contextOf(req),
    });
    res.append('Set-Cookie', cookieText(STAFF_SESSION_COOKIE, result.token));
    res.append('Set-Cookie', cookieText(STAFF_PENDING_COOKIE, '', { maxAgeSeconds: 0 }));
    appendTrustCookie(res, result.trustValue, this.runtime.config.loginTrustSeconds);
    return { recoveryCodes: result.recoveryCodes };
  }
}
