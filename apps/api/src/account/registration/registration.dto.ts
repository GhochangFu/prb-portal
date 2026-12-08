// The bodies of the registration steps 1, 2 and 3. The ValidationPipe refuses a body with another
// key or with a missing key (400). The lengths count UTF-16 units (a pattern without the flag u), so
// a long text is refused before any other work. The rules of @prb/accounts and of @prb/notify then
// check the form of each value.
import { IsObject, IsOptional, IsString, Matches } from 'class-validator';

export class RegistrationStartDto {
  // At most 400 units. normalizeName then checks the name.
  @IsString()
  @Matches(/^[\s\S]{0,400}$/)
  name!: string;

  // At most 10 units. checkDateOfBirth then checks the date.
  @IsString()
  @Matches(/^[\s\S]{0,10}$/)
  dateOfBirth!: string;

  // At most 20 units. normalizeRecipient then checks the mobile number.
  @IsString()
  @Matches(/^[\s\S]{0,20}$/)
  mobile!: string;

  // 1 to 100 units. consumeVerification then checks the form: a token of a bad form gives the same
  // 422 as a used token.
  @IsString()
  @Matches(/^[\s\S]{1,100}$/)
  verificationToken!: string;

  // The solution of a challenge ({ challenge, nonce }), when the gate asks for one. Only the type
  // is checked here: the adapter checks the form (428, not 400).
  @IsOptional()
  @IsObject()
  botCheck?: unknown;
}

export class RegistrationEmailDto {
  // 1 to 100 units. The draft store gives no draft for a value of another form.
  @IsString()
  @Matches(/^[\s\S]{1,100}$/)
  registrationId!: string;

  // At most 320 units. normalizeRecipient then checks the address.
  @IsString()
  @Matches(/^[\s\S]{0,320}$/)
  email!: string;

  @IsString()
  @Matches(/^[\s\S]{1,100}$/)
  verificationToken!: string;
}

export class RegistrationCompleteDto {
  // 1 to 100 units. The draft store gives no draft for a value of another form.
  @IsString()
  @Matches(/^[\s\S]{1,100}$/)
  registrationId!: string;

  // At most 512 units. normalizePassword and checkPasswordRules then check the password (422).
  @IsString()
  @Matches(/^[\s\S]{0,512}$/)
  password!: string;
}
