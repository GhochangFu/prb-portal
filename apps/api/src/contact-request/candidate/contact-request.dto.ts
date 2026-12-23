// The bodies of the public contact request routes (R1-105). The ValidationPipe refuses a body with
// another key or with a missing key (400): no key gives a time, a contact value or a request ID.
// The service then checks the registration number and the date (400), before a read of an account.
import { IsObject, IsOptional, IsString, Matches } from 'class-validator';

export class ContactRequestCodesDto {
  // 1 to 30 units. parseLogin of @prb/accounts then checks the form.
  @IsString()
  @Matches(/^[\s\S]{1,30}$/)
  registrationNo!: string;

  // YYYY-MM-DD. checkDateOfBirth of @prb/accounts then checks the day.
  @IsString()
  @Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  dateOfBirth!: string;

  // The solution of a challenge ({ challenge, nonce }), when the gate asks for one. Only the type
  // is checked here: the adapter checks the form (428, not 400).
  @IsOptional()
  @IsObject()
  botCheck?: unknown;
}

export class ContactRequestCompleteDto {
  // The same form as in ContactRequestCodesDto.
  @IsString()
  @Matches(/^[\s\S]{1,30}$/)
  registrationNo!: string;

  @IsString()
  @Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  dateOfBirth!: string;

  // The code of the SMS and the code of the e-mail.
  @IsString()
  @Matches(/^[0-9]{6}$/)
  mobileCode!: string;

  @IsString()
  @Matches(/^[0-9]{6}$/)
  emailCode!: string;
}
