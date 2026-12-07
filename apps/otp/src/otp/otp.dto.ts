// The body of the OTP routes. The ValidationPipe refuses a body with another key (400).
import { CHANNELS, PUBLIC_PURPOSES, type Channel } from '@prb/notify';
import { IsIn, IsString, Matches, MaxLength } from 'class-validator';

// The longest recipient text that the route reads. The recipient rules of @prb/notify then
// check the form (mobile number: 20 characters at most; email address: 254 at most).
const RECIPIENT_MAX = 320;

export class OtpRequestDto {
  // Only registration and password_reset. contact_change is behind a login (R1-06).
  @IsIn(PUBLIC_PURPOSES)
  purpose!: (typeof PUBLIC_PURPOSES)[number];

  @IsIn(CHANNELS)
  channel!: Channel;

  @IsString()
  @MaxLength(RECIPIENT_MAX)
  recipient!: string;
}

export class OtpVerifyDto extends OtpRequestDto {
  // 6 ASCII digits. Another form (other digits, a space, a number) is a bad body and not a try.
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code!: string;
}
