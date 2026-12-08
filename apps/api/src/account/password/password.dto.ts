// The body of the password change. The ValidationPipe refuses a body with another key or with a
// missing key (400). The lengths count UTF-16 units (a pattern without the flag u), so a long text
// is refused before any hash work. The service then checks the current password and the password
// rules (422).
import { IsString, Matches } from 'class-validator';

export class PasswordChangeDto {
  // At most 512 units.
  @IsString()
  @Matches(/^[\s\S]{0,512}$/)
  currentPassword!: string;

  // At most 512 units. normalizePassword and checkPasswordRules then check the password (422).
  @IsString()
  @Matches(/^[\s\S]{0,512}$/)
  newPassword!: string;
}
