// The answers, the bodies and the input checks of the routes of the configuration publish (R1-29,
// design §8.3, §8.4, §16). The drive code and the version go to the store only after the pattern
// check. A query key that the route does not know, or a repeated key, gives 400. The global
// ValidationPipe refuses a body key that the route does not know, or a value of a wrong type (400).
import { BadRequestException } from '@nestjs/common';
import { IsOptional, IsString, Matches } from 'class-validator';
import type {
  CompareSections,
  PublishState,
  RecheckState,
  RecheckView,
  TestCandidateReport,
} from '@prb/drive-config/publish';
import type { Request } from 'express';

// A version in the path or in the query: 1 to 6 digits, with no leading zero.
const VERSION_PATTERN = /^[1-9][0-9]{0,5}$/;

export interface Names {
  en: string;
  bn: string;
}

// A staff account of a version. The name is '' when the account does not exist.
export interface Person {
  id: string;
  name: string;
}

// 1 drive of the drive list (route 1).
export interface DriveItem {
  driveCode: string;
  driveState: string;
  names: Names | null;
  publishedVersion: number | null;
  inProgress: { version: number; state: PublishState } | null;
  latestVersion: number | null;
}

export interface DrivesBody {
  drives: DriveItem[];
}

// 1 version of a drive with its publish state (route 2). The times are ISO 8601.
export interface VersionItem {
  version: number;
  state: PublishState;
  contentHash: string;
  recordedAt: string;
  preparedBy: Person | null;
  preparedAt: string | null;
  decidedBy: Person | null;
  decidedAt: string | null;
  refusalReason: string | null;
  publishedBy: Person | null;
  publishedAt: string | null;
}

export interface VersionListBody {
  driveCode: string;
  names: Names | null;
  publishedVersion: number | null;
  versions: VersionItem[];
}

// The newest re-check list of the version, in short (route 3).
export interface RecheckSummary {
  state: RecheckState;
  madeAt: string;
  checked: number;
  notEligible: number;
  feeChanged: number;
  otherVersion: number;
}

export interface VersionBody extends VersionItem {
  driveCode: string;
  names: Names | null;
  publishedVersion: number | null;
  testCandidates: TestCandidateReport;
  recheck: RecheckSummary | null;
}

export interface CompareBody {
  driveCode: string;
  from: number;
  to: number;
  identical: boolean;
  sections: CompareSections;
}

// The answer of a state change (routes 5 to 8, 10, 11).
export interface StateBody {
  driveCode: string;
  version: number;
  state: PublishState;
}

// The counts of a new re-check list.
export interface RecheckCounts {
  checked: number;
  notEligible: number;
  feeChanged: number;
}

// The answer of a publish (route 8). A corrigendum also has the counts of its re-check list.
export interface PublishStateBody extends StateBody {
  recheck?: RecheckCounts;
}

// The newest re-check list of a version (route 9). Each list has at most 1000 entries, in the order
// of the application ID; the counts are those of the complete list. An entry has no value of the
// application (no name, no birth date, no mobile).
export interface RecheckBody {
  driveCode: string;
  fromVersion: number;
  toVersion: number;
  state: RecheckState;
  madeAt: string;
  checked: number;
  notEligibleCount: number;
  feeChangedCount: number;
  otherVersionCount: number;
  notEligible: RecheckView['notEligible'];
  feeChanges: RecheckView['feeChanges'];
}

// The body of a prepare and of a publish. The reason is optional; the service refuses more than
// 1000 code points (422 reason_too_long). The audit event has the reason.
export class PrepareBody {
  @IsOptional()
  @IsString()
  reason?: string | null;
}

export class PublishBody {
  @IsOptional()
  @IsString()
  reason?: string | null;
}

// The body of an approval: the hash of the content that the approver saw (64 lower-case hex
// characters, else 400) and an optional reason.
export class ApproveBody {
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  contentHash!: string;

  @IsOptional()
  @IsString()
  reason?: string | null;
}

// The body of a refusal. A reason that is not a string gives 400. The service checks the text: no
// reason, an empty reason or only white space gives 422 reason_required, more than 1000 code points
// 422 reason_too_long.
export class RefuseBody {
  @IsOptional()
  @IsString()
  reason?: string | null;
}

// The body of the approval of a re-check list by a PRB admin: an optional reason.
export class RecheckApproveBody {
  @IsOptional()
  @IsString()
  reason?: string | null;
}

// The body of the refusal of a re-check list by a PRB admin. A reason that is not a string gives
// 400. The service checks the text as for RefuseBody (422 reason_required, reason_too_long).
export class RecheckRefuseBody {
  @IsOptional()
  @IsString()
  reason?: string | null;
}

// The query of a route that has no query: each key gives 400.
export function noQuery(req: Request): void {
  if (Object.keys(req.query).length > 0) throw new BadRequestException();
}

// The values of the query keys of a route. A key that is not in the list, or a repeated key (its
// value is an array), gives 400. A key that is not there gives undefined.
export function queryOf<K extends string>(
  req: Request,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const known: readonly string[] = keys;
  if (Object.keys(req.query).some((key) => !known.includes(key))) throw new BadRequestException();
  const values: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value: unknown = req.query[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') throw new BadRequestException();
    values[key] = value;
  }
  return values;
}

// The number of a version text, or 400 when the text does not match the pattern.
export function versionNumber(text: string | undefined): number {
  if (text === undefined || !VERSION_PATTERN.test(text)) throw new BadRequestException();
  return Number(text);
}
