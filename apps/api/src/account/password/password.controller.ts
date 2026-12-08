// The password change route of the candidate group (design 16, owner answers Q9 and Q14). It needs
// a session: LoginGuard checks the session cookie and the Origin of the portal (a request from
// another site gives 403). The answer is 204 with the cookie of the new session token.
import { Body, Controller, HttpCode, Inject, Put, Req, Res } from '@nestjs/common';
import { cookieText } from '@prb/http';
import type { Request, Response } from 'express';
import { SESSION_COOKIE } from '../session/session.store.js';
import { PasswordChangeDto } from './password.dto.js';
import { PasswordService } from './password.service.js';

@Controller('candidate/v1/account')
export class PasswordController {
  constructor(@Inject(PasswordService) private readonly passwords: PasswordService) {}

  @Put('password')
  @HttpCode(204)
  async change(
    @Body() body: PasswordChangeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { token } = await this.passwords.change(
      { currentPassword: body.currentPassword, newPassword: body.newPassword },
      req,
    );
    // append, not setHeader: an answer can set more than 1 cookie.
    res.append('Set-Cookie', cookieText(SESSION_COOKIE, token));
  }
}
