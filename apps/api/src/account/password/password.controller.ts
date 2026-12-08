// The password change route of the candidate group (design 16, owner answers Q9 and Q14). It needs
// a session: LoginGuard checks the session cookie and the Origin of the portal (a request from
// another site gives 403). The answer is 204 with the cookie of the new session token, or with a
// cleared cookie when the rotation was refused (item gate run 4 G5).
import { Body, Controller, HttpCode, Inject, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { appendSessionCookie } from '../session/session-cookie.js';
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
    const change = await this.passwords.change(
      { currentPassword: body.currentPassword, newPassword: body.newPassword },
      req,
    );
    appendSessionCookie(res, change);
  }
}
