// The path, the bodies and the answers of the routes of the configuration drafts (R1-108). The
// global ValidationPipe refuses each other key, at each level (400).
import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import type {
  BasicChange,
  ChangedCandidate,
  DraftBasic,
  DraftCheckResult,
  DraftOtherParts,
  DraftRow,
  DraftSeatMatrix,
  DraftWarningCode,
  SeatMatrixInput,
  SendView,
} from '@prb/drive-config/draft';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  NotContains,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { draftNotFound } from './errors.js';

const DRAFT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The ID of a draft in the path, in lower case. Each other text gives 404 with no query.
@Injectable()
export class DraftIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const id = value.toLowerCase();
    if (!DRAFT_ID.test(id)) throw draftNotFound();
    return id;
  }
}

function decorators(...list: PropertyDecorator[]): PropertyDecorator {
  return (target, key) => {
    for (const decorate of list) decorate(target, key);
  };
}

// A text of `min` to `max` characters. PostgreSQL text cannot hold U+0000.
function IsText(max: number, min = 0): PropertyDecorator {
  return decorators(IsString(), NotContains('\u0000'), Length(min, max));
}

// The store checks the form of the 2 drive codes (404 version_not_found, 422
// config_draft_code_invalid).
export class StartDraftDto {
  @IsText(200, 1)
  sourceDrive!: string;

  @IsInt()
  @Min(1)
  @Max(999_999)
  sourceVersion!: number;

  @IsText(200)
  driveCode!: string;
}

// ---- The body of a save. The values are stored as typed; the check judges them. ----

const PARTS = ['names', 'dates', 'editWindow', 'posts', 'fees'] as const;
const NUMBER_LIMIT = 1e12;

function IsAmount(): PropertyDecorator {
  return decorators(IsNumber(), Min(-NUMBER_LIMIT), Max(NUMBER_LIMIT));
}

// A necessary key that can be null.
function OrNull(): PropertyDecorator {
  return ValidateIf((_body, value) => value !== null);
}

class NamesPart {
  @IsText(400)
  nameEn!: string;

  @IsText(400)
  nameBn!: string;

  @IsText(200)
  advertisementNo!: string;
}

class DatesPart {
  @IsText(40)
  opensAt!: string;

  @IsText(40)
  closesAt!: string;

  @IsText(40)
  ageReferenceDate!: string;
}

class EditWindowPart {
  @IsText(40)
  opensAt!: string;

  @IsText(40)
  closesAt!: string;

  @OrNull()
  @IsAmount()
  maxEdits!: number | null;
}

class PostPart {
  // The index of the row in the stored list; null: a new row.
  @OrNull()
  @IsInt()
  @Min(0)
  @Max(59)
  from!: number | null;

  @IsText(64)
  code!: string;

  @IsText(400)
  nameEn!: string;

  @IsText(400)
  nameBn!: string;

  @OrNull()
  @IsAmount()
  total!: number | null;
}

class EsahajPart {
  @IsBoolean()
  enabled!: boolean;

  @IsAmount()
  chargePaise!: number;
}

class FeeRowPart {
  @IsText(128, 1)
  id!: string;

  @IsAmount()
  applicationFee!: number;

  @IsAmount()
  processingCharge!: number;
}

class FeesPart {
  @IsObject()
  @ValidateNested()
  @Type(() => EsahajPart)
  esahaj!: EsahajPart;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => FeeRowPart)
  rows!: FeeRowPart[];
}

// changeOf checks that the object of `part` is there, and no other one.
export class SaveBasicDto {
  @IsInt()
  @Min(1)
  revision!: number;

  @IsIn(PARTS)
  part!: (typeof PARTS)[number];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NamesPart)
  names?: NamesPart;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DatesPart)
  dates?: DatesPart;

  // null: no edit window.
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => EditWindowPart)
  editWindow?: EditWindowPart | null;

  // The loader refuses more than 50 posts.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => PostPart)
  posts?: PostPart[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => FeesPart)
  fees?: FeesPart;
}

// The change of the store. 400 when the object of the part is absent, or when another one is there.
export function changeOf(body: SaveBasicDto): BasicChange {
  const { part, names, dates, editWindow, posts, fees } = body;
  if (PARTS.some((name) => name !== part && body[name] !== undefined)) {
    throw new BadRequestException();
  }
  // The compare with null: @IsOptional() lets it pass for each object.
  if (part === 'names' && names != null) {
    const { nameEn, nameBn, advertisementNo } = names;
    return { part, nameEn, nameBn, advertisementNo };
  }
  if (part === 'dates' && dates != null) {
    const { opensAt, closesAt, ageReferenceDate } = dates;
    return { part, opensAt, closesAt, ageReferenceDate };
  }
  if (part === 'editWindow' && editWindow !== undefined) return { part, editWindow };
  if (part === 'posts' && posts != null) return { part, posts };
  if (part === 'fees' && fees != null) {
    return { part, esahaj: fees.esahaj, rows: fees.rows };
  }
  throw new BadRequestException();
}

// ---- The body of a save of the seat matrix. The check of the draft judges the numbers. ----

class KindPart {
  @IsText(64)
  code!: string;

  @IsText(400)
  nameEn!: string;

  @IsText(400)
  nameBn!: string;
}

class HorizontalPart {
  @IsText(64)
  kind!: string;

  @OrNull()
  @IsAmount()
  seats!: number | null;
}

class GenderPart {
  @OrNull()
  @IsAmount()
  M!: number | null;

  @OrNull()
  @IsAmount()
  F!: number | null;

  @OrNull()
  @IsAmount()
  T!: number | null;
}

class CellPart {
  @IsText(64)
  category!: string;

  @OrNull()
  @IsAmount()
  seats!: number | null;

  @IsArray()
  @ArrayMaxSize(40)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => HorizontalPart)
  horizontal!: HorizontalPart[];

  // null: the post has no gender split.
  @OrNull()
  @IsObject()
  @ValidateNested()
  @Type(() => GenderPart)
  gender!: GenderPart | null;
}

class MatrixPostPart {
  @IsText(64)
  post!: string;

  @IsBoolean()
  split!: boolean;

  @IsArray()
  @ArrayMaxSize(6)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CellPart)
  cells!: CellPart[];
}

export class SaveSeatMatrixDto implements SeatMatrixInput {
  @IsInt()
  @Min(1)
  revision!: number;

  // The loader refuses more than 20 kinds: the 21st one must reach the check.
  @IsArray()
  @ArrayMaxSize(40)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => KindPart)
  kinds!: KindPart[];

  @IsArray()
  @ArrayMaxSize(60)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => MatrixPostPart)
  posts!: MatrixPostPart[];
}

// checkReason gives the 422 of a reason that is absent, empty or longer than 1000 code points.
export class DiscardDraftDto {
  @IsInt()
  @Min(1)
  revision!: number;

  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}

// The person names each accepted candidate. The new results come from the check, never from a body.
export class AcceptResultsDto {
  @IsInt()
  @Min(1)
  revision!: number;

  // The service makes 1 space of a line break, then checkReason gives the 422.
  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  candidateIds!: string[];
}

export class SendDraftDto {
  @IsInt()
  @Min(1)
  revision!: number;

  // As the reason of an accept.
  @IsOptional()
  @IsString()
  @NotContains('\u0000')
  @Matches(/^[\s\S]{0,4000}$/u)
  reason?: string | null;
}

// The page names the request, so an old page cannot cancel a newer one.
export class CancelSendDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase() : value,
  )
  @IsString()
  @Matches(DRAFT_ID)
  requestId!: string;
}

export class NextVersionDto {
  @IsInt()
  @Min(1)
  revision!: number;
}

// ---- The answers. ----

export interface Person {
  id: string;
  name: string; // '' for an ID with no account
}

export interface DraftSummary {
  id: string;
  driveCode: string;
  version: number;
  state: DraftRow['state'];
  revision: number;
  names: DraftBasic['names'];
  source: { driveCode: string; version: number };
  createdBy: Person;
  createdAt: string;
  updatedBy: Person;
  updatedAt: string;
}

export interface DraftRequest extends Pick<
  SendView,
  'id' | 'state' | 'version' | 'resultCode' | 'expectedVersion' | 'versionStored'
> {
  requestedBy: Person;
  requestedAt: string;
  finishedAt: string | null;
}

export interface DraftBody extends DraftSummary {
  writers: Person[];
  basic: DraftBasic;
  otherParts: DraftOtherParts;
  warnings: { code: DraftWarningCode }[];
  // The newest request to record the draft. The reason is not in it.
  request: DraftRequest | null;
  database: 'none' | 'creating' | 'ready' | 'failed';
  // The highest version of the drive, when the draft does not contain it.
  newerVersion: number | null;
}

// The open drafts, the newest change first.
export interface DraftListBody {
  drafts: DraftSummary[];
}

export interface PrefixWarning {
  code: 'same_application_prefix';
  drive: string;
  prefix: string;
}

export interface DraftCheckBody extends DraftCheckResult {
  id: string;
  revision: number;
  warnings: PrefixWarning[];
}

// The raw matrix of the draft, also when the loader refuses it.
export interface DraftMatrixBody {
  revision: number;
  state: DraftRow['state'];
  matrix: DraftSeatMatrix;
}

// changed: null for a loader error, a file error or a gap. Then nothing can be accepted.
export interface DraftResultsBody {
  revision: number;
  total: number;
  gaps: number;
  changed: ChangedCandidate[] | null;
}
