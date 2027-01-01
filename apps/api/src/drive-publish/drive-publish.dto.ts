// The answers, the bodies and the input checks of the routes of the configuration publish (R1-29,
// design §8.3, §8.4, §16). The drive code and the version go to the store only after the pattern
// check. A query key that the route does not know, or a repeated key, gives 400. The global
// ValidationPipe refuses a body key that the route does not know, or a value of a wrong type (400).
import { BadRequestException } from '@nestjs/common';
import { IsBoolean, IsString, Matches, NotContains, ValidateIf } from 'class-validator';
import type {
  CompareSections,
  ConfigLabels,
  PublishState,
  RecheckRunView,
  RecheckState,
  RecheckView,
  SeatMatrixView,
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

// 1 version of a drive with its publish state (route 2). The times are ISO 8601. publishedBy and
// publishedAt: who asked to publish the version, and when. liveAt: the time the version became live
// (the first publish, or the approval of its re-check by a PRB admin), else null. withdrawnBy,
// withdrawnAt and withdrawalReason: who withdrew the approved version, when and why (R1-56), else
// null.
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
  liveAt: string | null;
  withdrawnBy: Person | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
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
  /** All submitted applications of the drive (R1-92). null: a list from before R1-92. */
  total: number | null;
  cancelled: number;
  undecided: number;
  late: number;
}

// The newest re-check run of the version when it works or failed (route 3, R1-92).
export interface RecheckRunBody extends Omit<RecheckRunView, 'startedAt'> {
  startedAt: string;
}

// The decision on a version in the state `prepared` (R1-108, owner answer Q1 (a)). mine: why the
// caller cannot decide (`writer`: the caller changed or sent the draft of the version), else null.
// anySuperAdminLeft: false when each active super admin is the preparer or a writer.
export interface VersionDecision {
  mine: 'preparer' | 'writer' | null;
  anySuperAdminLeft: boolean;
}

// Route 3. decision: null in each state other than `prepared`. origin: the source of the draft of
// the version (R1-108), or null for a version from the command. labels: the English and Bengali labels of each field and each document of the
// configuration of the version, by ID (owner answer Q8); empty maps when the content cannot be
// loaded.
export interface VersionBody extends VersionItem {
  driveCode: string;
  names: Names | null;
  publishedVersion: number | null;
  testCandidates: TestCandidateReport;
  recheck: RecheckSummary | null;
  recheckRun: RecheckRunBody | null;
  decision: VersionDecision | null;
  origin: { sourceDrive: string; sourceVersion: number } | null;
  labels: ConfigLabels;
  // The seat matrix of the configuration of the version (R1-11, design §8.5); null when the
  // version has none or its content cannot be loaded.
  seatMatrix: SeatMatrixView | null;
}

export interface CompareBody {
  driveCode: string;
  from: number;
  to: number;
  identical: boolean;
  sections: CompareSections;
}

// The answer of a state change (routes 5 to 8, 10, 11, 13).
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

// The answer of a publish (route 8). A corrigendum also has the counts of its re-check list, or
// recheckRunning: the run needs more time and goes on (R1-92).
export interface PublishStateBody extends StateBody {
  recheck?: RecheckCounts;
  recheckRunning?: true;
}

// The newest re-check list of a version (route 9). Each list has at most 1000 entries, in the order
// of the application ID; the counts are those of the complete list. An entry has no value of the
// application (no name, no birth date, no mobile).
export interface RecheckBody {
  /** The ID of this list, for the approval. */
  recheckId: string;
  driveCode: string;
  fromVersion: number;
  toVersion: number;
  state: RecheckState;
  madeAt: string;
  checked: number;
  notEligibleCount: number;
  feeChangedCount: number;
  otherVersionCount: number;
  /** All submitted applications of the drive (R1-92). null: a list from before R1-92. */
  total: number | null;
  /** Not checked, because PRB cancelled them. */
  cancelled: number;
  /** The new version does not refuse them, and it has no result. */
  undecided: number;
  /** Checked at the approval: they came after the list. */
  late: number;
  /** Changes under an older version after this list. null: the drive database did not answer. */
  changedSince: number | null;
  notEligible: RecheckView['notEligible'];
  feeChanges: RecheckView['feeChanges'];
}

// The body of the routes 5, 7, 8 and 11 (route 10 adds a key): an optional reason. A reason that is not a string,
// also null, gives 400 (API contract, input rule 4). The service checks the text: more than 1000
// code points gives 422 reason_too_long; on the routes that need a reason (7 and 11), no reason, an
// empty reason or only white space gives 422 reason_required. The audit event has the reason. 1
// class for these routes: their bodies have the same rules.
export class ReasonBody {
  // IsOptional would also skip null; only a missing key skips the check.
  @ValidateIf((_body: object, value: unknown) => value !== undefined)
  @IsString()
  @NotContains('\u0000')
  reason?: string;
}

// The body of the approval of a re-check (route 10): includeLate also checks the applications that
// came after the list (R1-92). Only true or false, else 400. recheckId: the list that the person saw
// (route 9); another open list gives 409 recheck_stale.
export class RecheckApproveBody extends ReasonBody {
  @ValidateIf((_body: object, value: unknown) => value !== undefined)
  @IsBoolean()
  includeLate?: boolean;

  @ValidateIf((_body: object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^[1-9][0-9]{0,18}$/)
  recheckId?: string;
}

// The body of an approval (route 6): the hash of the content that the approver saw (64 lower-case
// hex characters, else 400) and the optional reason of ReasonBody.
export class ApproveBody extends ReasonBody {
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  contentHash!: string;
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
