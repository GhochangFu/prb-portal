// The registration routes of the candidate group, steps 1, 2 and 3 (owner decision 3). They are
// public: a person who registers has no session. The start has the bot check (action
// registration, design 16.1): after the rules of the body and before the token is consumed, so a
// refused start (428) changes no token. The complete sets the session cookie of the new account and
// ends the session of the cookie of the request (owner review 2 M7), as the login does.
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { LOGGER, clientIpOf, cookieText, cookieValue, requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { Public } from '../../common/public.decorator.js';
import type { AccountRuntime } from '../account.runtime.js';
import { enforceBotCheck } from '../bot-check.gate.js';
import { SESSION_COOKIE } from '../session/session.store.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import {
  RegistrationCompleteDto,
  RegistrationEmailDto,
  RegistrationStartDto,
} from './registration.dto.js';
import { RegistrationService, type StartResult } from './registration.service.js';

@Controller('candidate/v1/registration')
export class RegistrationController {
  constructor(
    @Inject(RegistrationService) private readonly registrations: RegistrationService,
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Public()
  @Post('start')
  @HttpCode(201)
  async start(
    @Body() body: RegistrationStartDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StartResult> {
    const input = this.registrations.startInput(body);
    const fields = { ip: clientIpOf(req), requestId: requestIdOf(req) };
    // An error of the gate (Redis) gives the log line of the service and 500.
    await this.registrations.guarded(fields.requestId, () =>
      enforceBotCheck(this.runtime, this.logger, req, res, 'registration', body.botCheck),
    );
    return this.registrations.start(input, fields);
  }

  @Public()
  @Post('email')
  @HttpCode(204)
  async email(@Body() body: RegistrationEmailDto, @Req() req: Request): Promise<void> {
    const input = this.registrations.emailInput(body);
    await this.registrations.setEmail(input, requestIdOf(req));
  }

  @Public()
  @Post('complete')
  @HttpCode(201)
  async complete(
    @Body() body: RegistrationCompleteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ registrationNumber: string }> {
    // A session cookie of the request is never used again: after the new session exists, the old
    // session ends on the server (ASVS 3.3), as at the login.
    const previous = cookieValue(req.headers.cookie, SESSION_COOKIE);
    const result = await this.registrations.complete(
      {
        registrationId: body.registrationId,
        password: body.password,
        ...(previous === undefined ? {} : { previousToken: previous }),
      },
      req,
    );
    // append, not setHeader: an answer can set more than 1 cookie.
    res.append('Set-Cookie', cookieText(SESSION_COOKIE, result.token));
    return { registrationNumber: result.registrationNumber };
  }
}
