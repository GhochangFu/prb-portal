// The answers and the input checks of the routes of the configuration publish (R1-29, design §8.3,
// §8.4, §16). The drive code and the version go to the store only after the pattern check. A query
// key that the route does not know, or a repeated key, gives 400.
import { BadRequestException } from '@nestjs/common';
import type { CompareSections, PublishState, TestCandidateReport } from '@prb/drive-config/publish';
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
  state: string;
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
