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
import { AccountRuleError, PASSWORD_MAX, parseLogin, type LoginId } from '@prb/accounts';
import { DEVICE_COOKIE, enforceBotCheck } from '@prb/bot-check';
import { errorFields } from '@prb/audit';
import { LOGGER, cookieText, cookieValue } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { loginAuditContextOf } from '../../audit/request-audit.js';
import { Public } from '../../common/public.decorator.js';
import type { AccountRuntime } from '../account.runtime.js';
import { clientIpOf, requestIdOf, sessionOf } from '../request.js';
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

// The login text, or 400 when it is not a mobile number or a registration number.
function loginOf(value: string): LoginId {
  try {
    return parseLogin(value);
  } catch (error) {
    if (error instanceof AccountRuleError) throw new BadRequestException();
    throw error;
  }
}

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
    const login = loginOf(body.login);
    if (Array.from(body.password.normalize('NFC')).length > PASSWORD_MAX) {
      throw new BadRequestException();
    }
    const ip = clientIpOf(req);
    const requestId = requestIdOf(req);
    await this.botCheck(req, res, ip, requestId, body.botCheck);
    const result = await this.logins.login({
      login,
      password: body.password,
      ip,
      requestId,
      auditOf: (accountId, action) => loginAuditContextOf(req, accountId, action),
    });
    // A session cookie of the request is never used again: after the new session exists, the old
    // session ends on the server (ASVS 3.3). An error of Redis gives 500 and no new cookie.
    const previous = cookieValue(req.headers.cookie, SESSION_COOKIE);
    if (previous !== undefined) {
      try {
        await this.runtime.sessions.end(previous);
      } catch (error) {
        this.logger.error(
          { event: 'session_end_failed', ...errorFields(error), requestId },
          'session end failed',
        );
        throw new InternalServerErrorException();
      }
    }
    // append, not setHeader: an answer can set more than 1 cookie.
    res.append('Set-Cookie', cookieText(SESSION_COOKIE, result.token));
    return { registrationNumber: result.registrationNumber };
  }

  // The gate of the bot check, with the action login. A new device gets the device cookie. An
  // error of the gate (Redis) gives 1 log line and 500.
  private async botCheck(
    req: Request,
    res: Response,
    ip: string,
    requestId: string | null,
    solution: unknown,
  ): Promise<void> {
    try {
      await enforceBotCheck(
        this.runtime.botCheck,
        {
          action: 'login',
          ip,
          deviceId: cookieValue(req.headers.cookie, DEVICE_COOKIE),
          solution,
        },
        {
          requestId,
          logger: this.logger,
          // append, not setHeader: the login also sets the session cookie.
          setCookie: (text) => res.append('Set-Cookie', text),
        },
      );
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

  @Delete()
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const { token, record } = sessionOf(req);
    const ip = clientIpOf(req);
    await this.runtime.sessions.end(token);
    res.append('Set-Cookie', cookieText(SESSION_COOKIE, '', { maxAgeSeconds: 0 }));
    this.logger.info(
      { event: 'logout', accountId: record.accountId, ip, requestId: requestIdOf(req) },
      'logout',
    );
  }
}
