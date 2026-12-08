// The bodies of the contact change routes. The ValidationPipe refuses a body with another key or
// with a missing key (400): no body key gives the old value or the account. normalizeRecipient of
// @prb/notify then checks newValue (400). checkVerification and consumeVerification check the form
// of a token: a token of a bad form gives the same 422 as a used token.
import { CHANNELS, type Channel } from '@prb/notify';
import { IsIn, IsString, Length, Matches, MaxLength } from 'class-validator';

export class ContactOtpDto {
  @IsIn(CHANNELS) channel!: Channel;
  @IsIn(['old', 'new']) target!: 'old' | 'new';
  @IsString() @MaxLength(320) newValue!: string;
}

export class ContactVerifyDto extends ContactOtpDto {
  // 6 ASCII digits.
  @IsString() @Matches(/^[0-9]{6}$/) code!: string;
}

export class ContactChangeDto {
  @IsIn(CHANNELS) channel!: Channel;
  @IsString() @MaxLength(320) newValue!: string;
  @IsString() @Length(1, 100) oldToken!: string;
  @IsString() @Length(1, 100) newToken!: string;
}
