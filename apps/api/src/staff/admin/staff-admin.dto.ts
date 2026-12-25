// The bodies of the management routes of the staff accounts (R1-07). The ValidationPipe refuses a
// body with another key (for example password, id or actorId) or a value of a wrong type (400).
// The target of each route comes only from the path. The service then checks the reason, the
// e-mail, the name, the role and the grant.
import { IsOptional, IsString, Matches, NotContains } from 'class-validator';

// The reason: at most 1000 code points (the flag u counts code points), else 400. No reason or
// only white space gives 422 reason_required in the service.
export class ReasonDto {
  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,1000}$/u)
  reason?: string;
}

export class CreateStaffDto extends ReasonDto {
  // 1 to 320 units. normalizeStaffEmail of @prb/staff then checks the form (at most 254).
  @IsString()
  @Matches(/^[\s\S]{1,320}$/)
  email!: string;

  // At most 1000 units. normalizeStaffName of @prb/staff then checks 1 to 200 code points.
  @IsString()
  @Matches(/^[\s\S]{0,1000}$/)
  name!: string;

  // isStaffRole of @prb/staff then checks the role (else 422 invalid_role).
  @IsString()
  @Matches(/^[\s\S]{1,64}$/)
  role!: string;
}

export class StaffRoleDto extends ReasonDto {
  @IsString()
  @Matches(/^[\s\S]{1,64}$/)
  role!: string;
}

// No driveCode: the grant has no drive. The catalogue allows it only for a code whose only scope
// is `all` (duplicate.check); else 422 scope_not_allowed.
export class GrantDto extends ReasonDto {
  @IsString()
  @Matches(/^[\s\S]{1,64}$/)
  code!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{0,52}$/)
  driveCode?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,32}$/)
  boardCode?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,32}$/)
  venueCode?: string;
}
