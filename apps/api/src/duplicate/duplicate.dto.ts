// The query of the queue list (R1-08; the filters drive and olderThanDays of R1-26) and the body
// of a decision (R1-08) and of an unlink (R1-50). The global ValidationPipe refuses each other key
// and a key given 2 times (400). drive has the form of DRIVE_CODE_PATTERN of @prb/summary; the
// service checks that it is a ready drive. olderThanDays is 1 to 365 with no leading zero.
import { IsOptional, IsString, Matches, NotContains } from 'class-validator';

export class ListQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^(open|duplicate|not_duplicate)$/)
  status?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([1-9][0-9]?|100)$/)
  limit?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/)
  cursor?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{0,52}$/)
  drive?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([1-9][0-9]?|[12][0-9]{2}|3[0-5][0-9]|36[0-5])$/)
  olderThanDays?: string;
}

// The body of a decision. The reason is checked by the service (422 reason_required or
// reason_too_long); here only its type and an upper limit of the size of the text.
export class DecisionDto {
  @IsString()
  @Matches(/^(duplicate|not_duplicate)$/)
  decision!: string;

  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}

// The body of an unlink. The service checks the values (422); here only the type and an upper
// limit of the size of each text.
export class UnlinkDto {
  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reasonCode?: string | null;

  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}
