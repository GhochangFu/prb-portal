// The challenge route of the bot check (R1-06, design 16.1, owner decision 2026-12-08). It is
// public: a person who registers has no session. It writes nothing to Redis: the one-time mark is
// written only when a solution verifies.
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import type { IssuedChallenge } from '@prb/bot-check';
import { BotCheckChallengeDto } from './otp.dto.js';
import { OtpRuntimeService } from './otp.runtime.js';

@Controller('candidate/v1/bot-check')
export class BotCheckController {
  constructor(@Inject(OtpRuntimeService) private readonly otp: OtpRuntimeService) {}

  @Post('challenge')
  @HttpCode(200)
  challenge(@Body() body: BotCheckChallengeDto): IssuedChallenge {
    return this.otp.botCheck.issue(body.action);
  }
}
