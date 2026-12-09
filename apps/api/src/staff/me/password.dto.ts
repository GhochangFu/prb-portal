// The body of the password change of the own account (R1-07). The ValidationPipe refuses a body
// with another key or with a missing key (400). The lengths count UTF-16 units (a pattern without
// the flag u), so a very long text is refused before any hash work. The service then checks the
// current password and the password rules (422).
import { IsString, Matches } from 'class-validator';

export class StaffPasswordDto {
  // 1 to 1024 units.
  @IsString()
  @Matches(/^[\s\S]{1,1024}$/)
  currentPassword!: string;

  // 1 to 1024 units. checkStaffPassword of @prb/staff then checks 12 to 256 code points (422).
  @IsString()
  @Matches(/^[\s\S]{1,1024}$/)
  newPassword!: string;
}
