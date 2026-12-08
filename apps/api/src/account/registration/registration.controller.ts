// The registration routes of the candidate group, steps 1 and 2 (owner decision 3). They are
// public: a person who registers has no session. The start has the bot check (action
// registration, design 16.1): after the rules of the body and before the token is consumed, so a
// refused start (428) changes no token.
import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  InternalServerErrorException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { LOGGER, requestIdOf } from '@prb/http';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { Public } from '../../common/public.decorator.js';
import type { AccountRuntime } from '../account.runtime.js';
import { enforceBotCheck } from '../bot-check.gate.js';
import { ACCOUNT_RUNTIME } from '../tokens.js';
import { RegistrationEmailDto, RegistrationStartDto } from './registration.dto.js';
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
    const requestId = requestIdOf(req);
    try {
      await enforceBotCheck(this.runtime, this.logger, req, res, 'registration', body.botCheck);
    } catch (error) {
      // An error of the gate (Redis) gives 1 log line and 500.
      if (error instanceof HttpException) throw error;
      this.logger.error(
        { event: 'registration_failed', ...errorFields(error), requestId },
        'registration failed',
      );
      throw new InternalServerErrorException();
    }
    return this.registrations.start(input, requestId);
  }

  @Public()
  @Post('email')
  @HttpCode(204)
  async email(@Body() body: RegistrationEmailDto, @Req() req: Request): Promise<void> {
    const input = this.registrations.emailInput(body);
    await this.registrations.setEmail(input, requestIdOf(req));
  }
}
