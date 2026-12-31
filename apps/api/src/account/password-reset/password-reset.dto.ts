// The bodies of the password reset routes. The ValidationPipe refuses a body with another key or
// with a missing key (400). The lengths count UTF-16 units (a pattern without the flag u), so a
// long text is refused before any other work. parseLogin of @prb/accounts then checks the login
// text, and the password rules check the new password (422).
import { IsObject, IsOptional, IsString, Matches } from 'class-validator';

export class PasswordResetOtpDto {
  // 1 to 30 units. parseLogin then checks the form.
  @IsString()
  @Matches(/^[\s\S]{1,30}$/)
  login!: string;

  // The solution of a challenge ({ challenge, nonce }), when the gate asks for one. Only the type
  // is checked here: the adapter checks the form (428, not 400).
  @IsOptional()
  @IsObject()
  botCheck?: unknown;
}

export class PasswordResetVerifyDto {
  @IsString()
  @Matches(/^[\s\S]{1,30}$/)
  login!: string;

  // YYYY-MM-DD: the date of birth of the account (R1-159). The service compares it.
  @IsString()
  @Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  dateOfBirth!: string;

  // 6 ASCII digits.
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code!: string;
}

export class PasswordResetCompleteDto {
  @IsString()
  @Matches(/^[\s\S]{1,30}$/)
  login!: string;

  // YYYY-MM-DD: the date of birth of the account (R1-159). The service compares it.
  @IsString()
  @Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  dateOfBirth!: string;

  // 1 to 100 units. checkVerification then checks the form: a token of a bad form gives the same
  // 422 as a used token.
  @IsString()
  @Matches(/^[\s\S]{1,100}$/)
  verificationToken!: string;

  // At most 512 units. normalizePassword and checkPasswordRules then check the password (422).
  @IsString()
  @Matches(/^[\s\S]{0,512}$/)
  newPassword!: string;
}
