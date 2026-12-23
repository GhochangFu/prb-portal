// The bodies of the staff login (R1-07). The ValidationPipe refuses a body with another key (400).
// The lengths count UTF-16 units (a pattern without the flag u), so a long text is refused before
// any other work.
import { IsOptional, IsString, Matches } from 'class-validator';

export class StaffLoginDto {
  // 1 to 320 units. normalizeStaffEmail of @prb/staff then checks the form.
  @IsString()
  @Matches(/^[\s\S]{1,320}$/)
  email!: string;

  // 1 to 1024 units. The route then refuses more than 256 code points in NFC.
  @IsString()
  @Matches(/^[\s\S]{1,1024}$/)
  password!: string;
}

// Exactly 1 of the 2 fields: the route checks it.
export class SecondFactorDto {
  // The 6 digits of the authenticator app.
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code?: string;

  // 1 to 32 units. normalizeRecoveryCode of @prb/staff then checks the form.
  @IsOptional()
  @IsString()
  @Matches(/^[\s\S]{1,32}$/)
  recoveryCode?: string;
}

// The first code of the authenticator app after the enrolment start.
export class EnrolVerifyDto {
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code!: string;
}

// The new code of the renew of the second factor (R1-105).
export class RenewSecondFactorDto {
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code!: string;
}

// The body of the extend of the session (R1-52): no field. The ValidationPipe refuses a body with
// a key (400).
export class ExtendSessionDto {}
