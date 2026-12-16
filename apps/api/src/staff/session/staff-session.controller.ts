// The session routes of the admin group (R1-07): login step 1 (public), login step 2 (the pending
// cookie of step 1) and the log out. The cookies are HttpOnly, Secure and SameSite=Strict, with the
// prefix __Host- and no Domain. A cookie of the request is never used as a new token. Step 2 also
// sets the cookie of a new trust of the device (R1-70); the service gets only the checked token of
// the trust cookie of the request. StaffGuard already checked req.ip, the Origin of the console
// and the Content-Type.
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
import {
  STAFF_TRUST_COOKIE,
  trustCookieText,
  trustTokenOf,
} from '../../common/login-trust/trust-cookie.js';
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

// The checked token of the staff trust cookie of the request (R1-70), if any: a cookie with a bad
// form or a bad signature, or 2 cookies of the name, is no cookie.
export function trustOf(req: Request, hmacKey: string): { trustToken?: string } {
  const token = trustTokenOf(req.headers.cookie, STAFF_TRUST_COOKIE, hmacKey);
  return token === undefined ? {} : { trustToken: token };
}

// The Set-Cookie of a new staff trust, when the answer has one.
export function appendTrustCookie(
  res: Response,
  trustValue: string | undefined,
  lifeSeconds: number,
): void {
  if (trustValue === undefined) return;
  res.append('Set-Cookie', trustCookieText(STAFF_TRUST_COOKIE, trustValue, lifeSeconds));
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
      ...trustOf(req, this.runtime.config.sessionHmacKey),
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
  // the cookie ends with the browser), clears the pending cookie and sets the trust cookie.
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
      ...trustOf(req, this.runtime.config.sessionHmacKey),
      ...contextOf(req),
    });
    res.append('Set-Cookie', cookieText(STAFF_SESSION_COOKIE, result.token));
    res.append('Set-Cookie', cookieText(STAFF_PENDING_COOKIE, '', { maxAgeSeconds: 0 }));
    appendTrustCookie(res, result.trustValue, this.runtime.config.loginTrustSeconds);
  }

  // The log out. The route is public, so that a log out with no session gives 204 (not an
  // error); the guard still checks the Origin. The handler reads the session cookie itself, and
  // the checked token of the trust cookie: the log out ends the trust of the device (owner
  // decision Q4 = b). The 204 always clears the session cookie and the trust cookie.
  @Public()
  @Delete()
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const { previousToken } = previousOf(req);
    if (previousToken !== undefined) {
      await this.logins.logout({
        token: previousToken,
        ...trustOf(req, this.runtime.config.sessionHmacKey),
        ...contextOf(req),
      });
    }
    res.append('Set-Cookie', cookieText(STAFF_SESSION_COOKIE, '', { maxAgeSeconds: 0 }));
    res.append('Set-Cookie', cookieText(STAFF_TRUST_COOKIE, '', { maxAgeSeconds: 0 }));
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
