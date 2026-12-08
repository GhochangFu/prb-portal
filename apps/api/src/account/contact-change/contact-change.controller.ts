// The contact change routes of the candidate group (design 7 and 16, owner answers Q5 and Q9).
// They need a session: LoginGuard checks the session cookie and the Origin of the portal (a request
// from another site gives 403). They have no bot check. The answer of a change of mobile has the
// cookie of the new session token; a change of e-mail sets no cookie.
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { cookieText } from '@prb/http';
import type { Request, Response } from 'express';
import { SESSION_COOKIE } from '../session/session.store.js';
import { ContactChangeDto, ContactOtpDto, ContactVerifyDto } from './contact-change.dto.js';
import {
  ContactChangeService,
  type ContactOtpAccepted,
  type ContactVerified,
} from './contact-change.service.js';

@Controller('candidate/v1/account')
export class ContactChangeController {
  constructor(@Inject(ContactChangeService) private readonly contacts: ContactChangeService) {}

  @Post('contact-change/otp')
  @HttpCode(202)
  otp(@Body() body: ContactOtpDto, @Req() req: Request): Promise<ContactOtpAccepted> {
    return this.contacts.requestOtp(body, req);
  }

  @Post('contact-change/verify')
  @HttpCode(200)
  verify(@Body() body: ContactVerifyDto, @Req() req: Request): Promise<ContactVerified> {
    return this.contacts.verifyOtp(body, req);
  }

  @Post('contact-change')
  @HttpCode(204)
  async change(
    @Body() body: ContactChangeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { token } = await this.contacts.change(body, req);
    // append, not setHeader: an answer can set more than 1 cookie.
    if (token !== null) res.append('Set-Cookie', cookieText(SESSION_COOKIE, token));
  }
}
