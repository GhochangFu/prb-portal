// The query of the queue list (R1-08). The global ValidationPipe refuses each other key (400).
import { IsOptional, IsString, Matches } from 'class-validator';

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
}
