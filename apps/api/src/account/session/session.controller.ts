// The session routes of the candidate group (design 16, owner answer Q3): the login (public), the
// times of the session, the extension of the idle end, and the log out. The session cookie is
// HttpOnly, Secure and SameSite=Strict. A cookie of the request is never used as a new token.
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Inject,
  InternalServerErrorException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { PASSWORD_MAX } from '@prb/accounts';
import { errorFields } from '@prb/audit';
import { LOGGER, clientIpOf, cookieText, cookieValue, requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { anonymousAuditContextOf, loginAuditContextOf } from '../../audit/request-audit.js';
import {
  TRUST_COOKIE,
  trustCookieText,
  trustTokenOf,
} from '../../common/login-trust/trust-cookie.js';
import { Public } from '../../common/public.decorator.js';
import type { AccountRuntime } from '../account.runtime.js';
import { enforceBotCheck } from '../bot-check.gate.js';
import { parseLoginInput } from '../login-input.js';
import { sessionOf } from '../request.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import { LoginService } from './login.service.js';
import { NoSessionTouch } from './no-touch.decorator.js';
import { LoginDto } from './session.dto.js';
import { SESSION_COOKIE } from './session.store.js';

export interface SessionTimes {
  idleExpiresInSeconds: number;
  absoluteExpiresInSeconds: number;
}

const MS = 1000;

@Controller('candidate/v1/session')
export class SessionController {
  constructor(
    @Inject(LoginService) private readonly logins: LoginService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // The checks of the body come before any hash: a bad login text or a password of more than 128
  // code points in NFC gives 400. Then the bot check (owner answer Q16): a refused login (428)
  // reads no account, takes no try of the lock and runs no hash.
  @Public()
  @Post()
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ registrationNumber: string }> {
    const login = parseLoginInput(body.login);
    if (Array.from(body.password.normalize('NFC')).length > PASSWORD_MAX) {
      throw new BadRequestException();
    }
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    await this.botCheck(req, res, requestId, body.botCheck);
    // A session cookie of the request is never used again: after the new session exists, the old
    // session ends on the server (ASVS 3.3), before the log line login_succeeded. An error of
    // Redis gives 500 and no new cookie.
    const previous = cookieValue(req.headers.cookie, SESSION_COOKIE);
    // The checked token of the trust cookie (R1-70): a cookie with a bad form or a bad signature,
    // or 2 cookies of the name, is no cookie. The service never gets the Cookie header.
    const trustToken = trustTokenOf(
      req.headers.cookie,
      TRUST_COOKIE,
      this.runtime.config.sessionHmacKey,
    );
    const result = await this.logins.login({
      login,
      password: body.password,
      ip,
      requestId,
      ...(previous === undefined ? {} : { previousToken: previous }),
      ...(trustToken === undefined ? {} : { trustToken }),
      auditOf: (accountId, action) => loginAuditContextOf(req, accountId, action),
      anonymousAuditOf: (action) => anonymousAuditContextOf(req, action),
    });
    // append, not setHeader: an answer can set more than 1 cookie.
    res.append('Set-Cookie', cookieText(SESSION_COOKIE, result.token));
    if (result.trustValue !== undefined) {
      res.append(
        'Set-Cookie',
        trustCookieText(TRUST_COOKIE, result.trustValue, this.runtime.config.loginTrustSeconds),
      );
    }
    return { registrationNumber: result.registrationNumber };
  }

  // The gate of the bot check, with the action login. A new device gets the device cookie. An
  // error of the gate (Redis) gives 1 log line and 500.
  private async botCheck(
    req: Request,
    res: Response,
    requestId: string | null,
    solution: unknown,
  ): Promise<void> {
    try {
      await enforceBotCheck(this.runtime, this.logger, req, res, 'login', solution);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error({ event: 'login_error', ...errorFields(error), requestId }, 'login error');
      throw new InternalServerErrorException();
    }
  }

  // The times to the idle end and to the absolute end, in whole seconds (rounded up). The idle
  // time is never more than the absolute time: the session ends at the earlier end. The route does
  // not move the idle end.
  @NoSessionTouch()
  @Get()
  times(@Req() req: Request): SessionTimes {
    const { record } = sessionOf(req);
    const { config } = this.runtime;
    const now = this.runtime.now().getTime();
    const absoluteEnd = record.createdAt + config.sessionAbsoluteSeconds * MS;
    const idleEnd = Math.min(record.lastSeenAt + config.sessionIdleSeconds * MS, absoluteEnd);
    return {
      idleExpiresInSeconds: Math.ceil((idleEnd - now) / MS),
      absoluteExpiresInSeconds: Math.ceil((absoluteEnd - now) / MS),
    };
  }

  // LoginGuard already moved the idle end of the session.
  @Post('extend')
  @HttpCode(204)
  extend(): void {
    // Nothing more to do.
  }

  // The log out ends the session and the trust of the device (owner decision Q4 = b): the checked
  // token of the trust cookie of the request (as the login reads it), only when it is a trust of
  // the account of the session. The answer always clears the session cookie and the trust cookie.
  @Delete()
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const { token, record } = sessionOf(req);
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    const trustToken = trustTokenOf(
      req.headers.cookie,
      TRUST_COOKIE,
      this.runtime.config.sessionHmacKey,
    );
    await this.runtime.sessions.end(token);
    res.append('Set-Cookie', cookieText(SESSION_COOKIE, '', { maxAgeSeconds: 0 }));
    res.append('Set-Cookie', cookieText(TRUST_COOKIE, '', { maxAgeSeconds: 0 }));
    if (trustToken !== undefined) await this.revokeTrust(trustToken, record.accountId, requestId);
    this.logger.info({ event: 'logout', accountId: record.accountId, ip, requestId }, 'logout');
  }

  // The end of the trust of the device at the log out. An error of Redis gives 1 log line and does
  // not stop the log out: the session already ended.
  private async revokeTrust(
    trustToken: string,
    accountId: string,
    requestId: string | null,
  ): Promise<void> {
    try {
      if (await this.runtime.loginTrust.revoke(trustToken, accountId)) {
        this.logger.info(
          { event: 'login_trust_revoked', accountId, by: 'logout', requestId },
          'login trust revoked',
        );
      }
    } catch (error) {
      this.logger.error(
        { event: 'login_trust_error', ...errorFields(error), accountId, by: 'logout', requestId },
        'login trust error',
      );
    }
  }
}
