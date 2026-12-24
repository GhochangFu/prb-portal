// The path, the bodies and the answers of the routes of the configuration drafts (R1-108). The
// global ValidationPipe refuses each other key, at each level (400).
import { Injectable, type PipeTransform } from '@nestjs/common';
import type {
  DraftBasic,
  DraftCheckResult,
  DraftOtherParts,
  DraftRow,
  DraftWarningCode,
} from '@prb/drive-config/draft';
import { IsInt, IsString, Length, Max, Min, NotContains } from 'class-validator';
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

// The store checks the form of the 2 drive codes (404 version_not_found, 422
// config_draft_code_invalid). PostgreSQL text cannot hold U+0000.
export class StartDraftDto {
  @IsString()
  @NotContains('\u0000')
  @Length(1, 200)
  sourceDrive!: string;

  @IsInt()
  @Min(1)
  @Max(999_999)
  sourceVersion!: number;

  @IsString()
  @NotContains('\u0000')
  @Length(0, 200)
  driveCode!: string;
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

export interface DraftBody extends DraftSummary {
  writers: Person[];
  basic: DraftBasic;
  otherParts: DraftOtherParts;
  warnings: { code: DraftWarningCode }[];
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
