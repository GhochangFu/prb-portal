// The password change route of the candidate group (design 16, owner answers Q9 and Q14). It needs
// a session: LoginGuard checks the session cookie and the Origin of the portal (a request from
// another site gives 403). The answer is 204 with the cookie of the new session token, or with a
// cleared cookie when the rotation was refused (item gate run 4 G5), and with the cookie of the new
// trust of the device (R1-70). The service gets only the checked token of the trust cookie.
import { Body, Controller, HttpCode, Inject, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  TRUST_COOKIE,
  trustCookieText,
  trustTokenOf,
} from '../../common/login-trust/trust-cookie.js';
import type { AccountRuntime } from '../account.runtime.js';
import { appendSessionCookie } from '../session/session-cookie.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import { PasswordChangeDto } from './password.dto.js';
import { PasswordService } from './password.service.js';

@Controller('candidate/v1/account')
export class PasswordController {
  constructor(
    @Inject(PasswordService) private readonly passwords: PasswordService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
  ) {}

  @Put('password')
  @HttpCode(204)
  async change(
    @Body() body: PasswordChangeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const { config } = this.runtime;
    const trustToken = trustTokenOf(req.headers.cookie, TRUST_COOKIE, config.sessionHmacKey);
    const change = await this.passwords.change(
      {
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        ...(trustToken === undefined ? {} : { trustToken }),
      },
      req,
    );
    appendSessionCookie(res, change.session);
    if (change.trustValue !== undefined) {
      res.append(
        'Set-Cookie',
        trustCookieText(TRUST_COOKIE, change.trustValue, config.loginTrustSeconds),
      );
    }
  }
}
