// The challenge route of the bot check in the candidate group (R1-06, design 16.1): the same
// route as in apps/otp, for the registration. It is public: a person who registers has no
// session. It writes nothing to Redis: the one-time mark is written only when a solution verifies.
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { BOT_CHECK_ACTIONS, type BotCheckAction, type IssuedChallenge } from '@prb/bot-check';
import { IsIn } from 'class-validator';
import { Public } from '../common/public.decorator.js';
import type { AccountRuntime } from './account.runtime.js';
import { ACCOUNT_RUNTIME } from './tokens.js';

export class BotCheckChallengeDto {
  @IsIn(BOT_CHECK_ACTIONS)
  action!: BotCheckAction;
}

@Controller('candidate/v1/bot-check')
export class BotCheckController {
  constructor(@Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime) {}

  @Public()
  @Post('challenge')
  @HttpCode(200)
  challenge(@Body() body: BotCheckChallengeDto): IssuedChallenge {
    return this.runtime.botCheck.issue(body.action);
  }
}
