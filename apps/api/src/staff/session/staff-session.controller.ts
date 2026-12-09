// The session routes of the admin group (R1-07): login step 1 (public), login step 2 (the pending
// cookie of step 1) and the log out. The cookies are HttpOnly, Secure and SameSite=Strict, with the
// prefix __Host- and no Domain. A cookie of the request is never used as a new token. StaffGuard
// already checked req.ip, the Origin of the console and the Content-Type.
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { clientIpOf, cookieText, cookieValue, requestIdOf } from '@prb/http';
import {
  STAFF_PASSWORD_MAX,
  normalizeRecoveryCode,
  normalizeStaffEmail,
  type StaffAccount,
} from '@prb/staff';
import type { Request, Response } from 'express';
import { anonymousAuditContextOf, type AuditAction } from '../../audit/request-audit.js';
import { Public } from '../../common/public.decorator.js';
import { StaffPending } from '../access.decorators.js';
import { pendingOf, staffLoginAuditContextOf } from '../request.js';
import type { StaffRuntime } from '../staff.runtime.js';
import { STAFF_RUNTIME } from '../tokens.js';
import {
  StaffLoginService,
  type SecondFactor,
  type StaffLoginContext,
} from './staff-login.service.js';
import { SecondFactorDto, StaffLoginDto } from './staff-session.dto.js';
import { STAFF_PENDING_COOKIE, STAFF_SESSION_COOKIE } from './staff-session.store.js';

// The IP address, the request ID and the audit context of a login request.
export function contextOf(req: Request): StaffLoginContext {
  return {
    ip: clientIpOf(req),
    requestId: requestIdOf(req),
    auditOf: (account: Pick<StaffAccount, 'id' | 'role'>, action: AuditAction) =>
      staffLoginAuditContextOf(req, account, action),
    anonymousAuditOf: (action: AuditAction) => anonymousAuditContextOf(req, action),
  };
}

// The token of the session cookie of the request, if any.
export function previousOf(req: Request): { previousToken?: string } {
  const previous = cookieValue(req.headers.cookie, STAFF_SESSION_COOKIE);
  return previous === undefined ? {} : { previousToken: previous };
}

@Controller('admin/v1/session')
export class StaffSessionController {
  constructor(
    @Inject(StaffLoginService) private readonly logins: StaffLoginService,
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
  ) {}

  // Step 1. The checks of the body come before any hash: a bad e-mail or a password of more than
  // 256 code points in NFC gives 400. The answer sets only the pending cookie.
  @Public()
  @Post()
  @HttpCode(200)
  async login(
    @Body() body: StaffLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ next: 'totp' | 'enrol' }> {
    let email: string;
    try {
      email = normalizeStaffEmail(body.email);
    } catch {
      throw new BadRequestException();
    }
    if (Array.from(body.password.normalize('NFC')).length > STAFF_PASSWORD_MAX) {
      throw new BadRequestException();
    }
    const result = await this.logins.passwordStep({
      email,
      password: body.password,
      ...contextOf(req),
    });
    // append, not setHeader: an answer can set more than 1 cookie.
    res.append(
      'Set-Cookie',
      cookieText(STAFF_PENDING_COOKIE, result.pendingToken, {
        maxAgeSeconds: this.runtime.config.pendingSeconds,
      }),
    );
    return { next: result.next };
  }

  // Step 2. Exactly 1 of code and recoveryCode. The answer sets the session cookie (no Max-Age:
  // the cookie ends with the browser) and clears the pending cookie.
  @StaffPending()
  @Post('second-factor')
  @HttpCode(204)
  async secondFactor(
    @Body() body: SecondFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const factor = this.factorOf(body);
    const result = await this.logins.secondFactor({
      pending: pendingOf(req),
      factor,
      ...previousOf(req),
      ...contextOf(req),
    });
    res.append('Set-Cookie', cookieText(STAFF_SESSION_COOKIE, result.token));
    res.append('Set-Cookie', cookieText(STAFF_PENDING_COOKIE, '', { maxAgeSeconds: 0 }));
  }

  // The log out. The route is public, so that a log out with no session gives 204 (not an
  // error); the guard still checks the Origin. The handler reads the session cookie itself.
  @Public()
  @Delete()
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const { previousToken } = previousOf(req);
    if (previousToken !== undefined) {
      await this.logins.logout({ token: previousToken, ...contextOf(req) });
    }
    res.append('Set-Cookie', cookieText(STAFF_SESSION_COOKIE, '', { maxAgeSeconds: 0 }));
  }

  private factorOf(body: SecondFactorDto): SecondFactor {
    if (body.code !== undefined && body.recoveryCode === undefined) return { code: body.code };
    if (body.recoveryCode !== undefined && body.code === undefined) {
      const recoveryCode = normalizeRecoveryCode(body.recoveryCode);
      if (recoveryCode !== undefined) return { recoveryCode };
    }
    throw new BadRequestException();
  }
}
