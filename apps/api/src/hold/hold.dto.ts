// The query of the queue of the held applications (R1-68) and the body of a decision. The global
// ValidationPipe refuses each other key and a key given 2 times (400). The patterns of limit and
// cursor are the patterns of the duplicate queue (ListQueryDto).
import { IsOptional, IsString, Matches, NotContains } from 'class-validator';

export class HoldListQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^([1-9][0-9]?|100)$/)
  limit?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/)
  cursor?: string;
}

// The body of a decision. The reason is checked by the service (422 reason_required or
// reason_too_long); here only its type and an upper limit of the size of the text.
export class HoldDecisionDto {
  @IsString()
  @Matches(/^(release|cancel)$/)
  decision!: string;

  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}
