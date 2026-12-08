// The body of the OTP routes and of the challenge route. The ValidationPipe refuses a body with
// another key (400).
import { BOT_CHECK_ACTIONS, type BotCheckAction } from '@prb/bot-check';
import { CHANNELS, PUBLIC_PURPOSES, type Channel } from '@prb/notify';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

// The longest recipient text that the route reads. The recipient rules of @prb/notify then
// check the form (mobile number: 20 characters at most; email address: 254 at most).
const RECIPIENT_MAX = 320;

export class OtpTargetDto {
  // Only registration and password_reset. contact_change is behind a login (R1-06).
  @IsIn(PUBLIC_PURPOSES)
  purpose!: (typeof PUBLIC_PURPOSES)[number];

  @IsIn(CHANNELS)
  channel!: Channel;

  @IsString()
  @MaxLength(RECIPIENT_MAX)
  recipient!: string;
}

export class OtpRequestDto extends OtpTargetDto {
  // The solution of a challenge ({ challenge, nonce }), when the gate asks for one. Only the
  // type is checked here: the adapter checks the form (428, not 400).
  @IsOptional()
  @IsObject()
  botCheck?: unknown;
}

// The verify has no bot check, so its body has no key botCheck.
export class OtpVerifyDto extends OtpTargetDto {
  // 6 ASCII digits. Another form (other digits, a space, a number) is a bad body and not a try.
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code!: string;
}

export class BotCheckChallengeDto {
  @IsIn(BOT_CHECK_ACTIONS)
  action!: BotCheckAction;
}
