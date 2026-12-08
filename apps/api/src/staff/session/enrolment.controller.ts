// The enrolment routes of the admin group (R1-07): the start (the secret, 1 time) and the verify of
// the first code (the recovery codes, 1 time, and the session). Both need the pending cookie of
// step 1. StaffGuard already checked req.ip, the Origin of the console and the Content-Type.
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { cookieText } from '@prb/http';
import type { Request, Response } from 'express';
import { StaffPending } from '../access.decorators.js';
import { pendingOf } from '../request.js';
import { EnrolmentService } from './enrolment.service.js';
import { contextOf, previousOf } from './staff-session.controller.js';
import { EnrolVerifyDto } from './staff-session.dto.js';
import { STAFF_PENDING_COOKIE, STAFF_SESSION_COOKIE } from './staff-session.store.js';

@Controller('admin/v1/session/enrol')
export class EnrolmentController {
  constructor(@Inject(EnrolmentService) private readonly enrolments: EnrolmentService) {}

  // No body. The answer has the secret and its otpauth URI.
  @StaffPending()
  @Post()
  @HttpCode(200)
  start(@Req() req: Request): Promise<{ secret: string; otpauthUri: string }> {
    return this.enrolments.start({ pending: pendingOf(req), ...contextOf(req) });
  }

  // The answer has the recovery codes, sets the session cookie (no Max-Age) and clears the pending
  // cookie.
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
      ...contextOf(req),
    });
    res.append('Set-Cookie', cookieText(STAFF_SESSION_COOKIE, result.token));
    res.append('Set-Cookie', cookieText(STAFF_PENDING_COOKIE, '', { maxAgeSeconds: 0 }));
    return { recoveryCodes: result.recoveryCodes };
  }
}
