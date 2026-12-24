// The path, the query and the bodies of the routes of the master data (R1-107). The global
// ValidationPipe refuses each other key and a query key given 2 times (400).
import { Injectable, type PipeTransform } from '@nestjs/common';
import { isMasterList, isMasterVersion, type MasterList } from '@prb/profile';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  NotContains,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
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

// The version of a row, as an answer gives it.
function IsVersion(): PropertyDecorator {
  return ValidateBy({
    name: 'isMasterVersion',
    validator: { validate: (value) => typeof value === 'string' && isMasterVersion(value) },
  });
}

// The reason of a change. The service checks it (422 reason_required or reason_too_long); here
// only its type, an upper limit of its size and U+0000, which PostgreSQL text cannot hold.
class ReasonDto {
  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}

// The 2 names of a row. The name rule of the loader checks them (422 master_name_invalid).
class NamesDto extends ReasonDto {
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,400}$/)
  nameEn!: string;

  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,400}$/)
  nameBn!: string;
}

// Each code with a wrong form gives its 422 in the change function, also a code with U+0000.
export class AddMasterDto extends NamesDto {
  @IsString()
  code!: string;

  @IsOptional()
  @IsString()
  parent?: string | null;

  @IsOptional()
  @IsString()
  commissionerate?: string | null;
}

export class RenameMasterDto extends NamesDto {
  @IsVersion()
  version!: string;
}

export class ActiveMasterDto extends ReasonDto {
  @IsBoolean()
  active!: boolean;

  @IsVersion()
  version!: string;
}

export class UnitMasterDto extends ReasonDto {
  // A necessary key: null clears the commissionerate.
  @ValidateIf((_body, value) => value !== null)
  @IsString()
  commissionerate!: string | null;

  @IsVersion()
  version!: string;
}
