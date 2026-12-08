// The bodies of the contact change routes. The ValidationPipe refuses a body with another key or
// with a missing key (400): no body key gives the old value or the account. normalizeRecipient of
// @prb/notify then checks newValue (400). The OTP service checks the form of a token: a token of a
// bad form gives the same 422 as a used token.
import { CHANNELS, type Channel } from '@prb/notify';
import {
  IsIn,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateBy,
  type ValidationArguments,
} from 'class-validator';

const TOKEN_MAX = 100;

// The rule of oldToken of the OTP request (owner answer Q18): for the target new, a text of 1 to
// 100 units (a token of the current value); for the target old, no key.
function OldTokenRule(): PropertyDecorator {
  return ValidateBy({
    name: 'oldTokenRule',
    validator: {
      validate(value: unknown, args?: ValidationArguments): boolean {
        const target: unknown = (args?.object as { target?: unknown } | undefined)?.target;
        if (target !== 'new') return value === undefined;
        return typeof value === 'string' && value.length >= 1 && value.length <= TOKEN_MAX;
      },
    },
  });
}

// The channel, the target and the new value of the OTP request and of the verify.
export class ContactTargetDto {
  @IsIn(CHANNELS) channel!: Channel;
  @IsIn(['old', 'new']) target!: 'old' | 'new';
  @IsString() @MaxLength(320) newValue!: string;
}

export class ContactOtpDto extends ContactTargetDto {
  // The OTP of the new value comes only after the OTP of the current value is verified: the
  // verification token of the current value. It is checked, not used.
  @OldTokenRule() oldToken?: string;
}

export class ContactVerifyDto extends ContactTargetDto {
  // 6 ASCII digits.
  @IsString() @Matches(/^[0-9]{6}$/) code!: string;
}

export class ContactChangeDto {
  @IsIn(CHANNELS) channel!: Channel;
  @IsString() @MaxLength(320) newValue!: string;
  @IsString() @Length(1, TOKEN_MAX) oldToken!: string;
  @IsString() @Length(1, TOKEN_MAX) newToken!: string;
}
