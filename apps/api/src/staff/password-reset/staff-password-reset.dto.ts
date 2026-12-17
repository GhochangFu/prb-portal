// The bodies of the staff password reset (R1-45). The ValidationPipe refuses a body with another
// key or with a missing key (400). The lengths count UTF-16 units (a pattern without the flag u), so
// a long text is refused before any other work. resetEmail then checks the form of the e-mail.
import { IsString, Matches } from 'class-validator';

export class StaffResetOtpDto {
  // 1 to 320 units.
  @IsString()
  @Matches(/^[\s\S]{1,320}$/)
  email!: string;
}

export class StaffResetVerifyDto {
  // 1 to 320 units.
  @IsString()
  @Matches(/^[\s\S]{1,320}$/)
  email!: string;

  // The 6 digits of the e-mail (ASCII digits only).
  @IsString()
  @Matches(/^[0-9]{6}$/)
  code!: string;
}
