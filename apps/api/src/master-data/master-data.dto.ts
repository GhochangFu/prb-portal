// The path and the query of the read routes of the master data (R1-107). The global ValidationPipe
// refuses each other key and a key given 2 times (400).
import { Injectable, type PipeTransform } from '@nestjs/common';
import { isMasterList, type MasterList } from '@prb/profile';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, NotContains } from 'class-validator';
import { CURSOR_PATTERN } from './cursor.js';
import { masterNotFound } from './errors.js';

// The name of a list in the path. Each other text gives 404.
@Injectable()
export class MasterListPipe implements PipeTransform<string, MasterList> {
  transform(value: string): MasterList {
    if (!isMasterList(value)) throw masterNotFound();
    return value;
  }
}

export class MasterListQueryDto {
  // 0 to 100 code points after NFC. PostgreSQL text cannot hold U+0000.
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.normalize('NFC') : value,
  )
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,100}$/u)
  q?: string;

  // The service checks its form, and refuses it for a list with no parent (400).
  @IsOptional()
  @IsString()
  parent?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(true|false)$/)
  active?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([1-9][0-9]?|100)$/)
  limit?: string;

  @IsOptional()
  @IsString()
  @Matches(CURSOR_PATTERN)
  cursor?: string;
}
