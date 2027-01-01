// The types of the publish store `@prb/drive-config/publish` (R1-29, design §8.3, §8.4): the publish
// states of a version, the refusal codes, the re-check of a corrigendum and its application port.
import type {
  CandidateResult,
  ChangeSection,
  DriveConfigResult,
  RecheckFeeChange,
  RecheckNotEligible,
  ReadableChange,
} from '@prb/drives';
import type { QueryExecutorProvider, Transaction } from 'kysely';
import type { CentralTables, DriveState } from '../tables.js';
import type { MarkBytes } from './recheck-marks.js';

/** A Kysely or a transaction of the prb_admin login on prb_central. */
export type Db = QueryExecutorProvider;
/**
 * A transaction of the prb_admin login in withAudit of @prb/audit. The caller must give withAudit the
 * option `{ isolationLevel: 'read committed' }`: each write function takes the lock of the drive
 * and then reads the rows again, and throws with another isolation.
 */
export type Trx = Transaction<CentralTables>;

/** `recorded`: the version has no publish row. */
export type PublishState =
  | 'recorded'
  | 'prepared'
  | 'approved'
  | 'refused'
  | 'awaiting_recheck'
  | 'recheck_refused'
  | 'published'
  | 'superseded'
  | 'withdrawn';

/**
 * 1 version of a drive with its publish state. A person is a staff account ID. `publishedBy` and
 * `publishedAt`: who asked to publish the version, and when. `liveAt`: the time the version became
 * live (the first publish, or the approval of its re-check), else `null`. `withdrawnBy`,
 * `withdrawnAt` and `withdrawalReason` (R1-56): set only in the state `withdrawn`.
 */
export interface VersionEntry {
  version: number;
  state: PublishState;
  contentHash: string;
  recordedAt: Date;
  preparedBy: string | null;
  preparedAt: Date | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  refusalReason: string | null;
  publishedBy: string | null;
  publishedAt: Date | null;
  liveAt: Date | null;
  withdrawnBy: string | null;
  withdrawnAt: Date | null;
  withdrawalReason: string | null;
}

/** 1 drive of the drive list of the console (route 1). */
export interface DriveStateEntry {
  driveCode: string;
  driveState: DriveState;
  /** From the published version, else from the highest readable version, else `null`. */
  names: { en: string; bn: string } | null;
  publishedVersion: number | null;
  inProgress: { version: number; state: 'prepared' | 'approved' | 'awaiting_recheck' } | null;
  latestVersion: number | null;
}

export type Refusal =
  | {
      code:
        | 'drive_not_found'
        | 'version_not_found'
        | 'recheck_not_found'
        | 'drive_not_ready'
        | 'version_not_newer'
        | 'version_unreadable'
        | 'content_changed'
        | 'approver_is_preparer'
        | 'approver_changed_draft'
        | 'approver_took_part'
        | 'test_candidates_missing'
        | 'test_candidates_failed'
        | 'recheck_stale'
        | 'recheck_running'
        | 'same_version'
        | 'legacy_layout_overflow';
    }
  | { code: 'invalid_state'; state: PublishState }
  | { code: 'version_in_progress'; version: number }
  | { code: 'version_unreadable'; detail: 'content_hash_mismatch' | 'invalid_content' };

export type Outcome<T> = ({ ok: true } & T) | ({ ok: false } & Refusal);

/** A configuration that the loader accepted. */
export type LoadedDriveConfig = Extract<DriveConfigResult, { ok: true }>;

/** The result of the stored test candidates of a version. `missing`: no stored test set. */
export interface TestCandidateReport {
  status: 'passed' | 'failed' | 'missing';
  total: number;
  passed: number;
  failed: number;
  /** The key `results` of the report of `runDrive`; `[]` when `missing`. */
  results: CandidateResult[];
}

/**
 * R1-92: the count of the submitted applications and the sum of their marks. The sum changes with
 * each submit, edit and cancel (recheck-marks.ts), so 2 equal markers have the same applications.
 */
export interface RecheckMarker {
  count: number;
  sum: number;
}

/** The kind of a publish of an approved version, or of a version in `awaiting_recheck`. */
export type PublishPlan =
  | { kind: 'first' }
  | {
      kind: 'corrigendum';
      fromVersion: number;
      oldConfig: LoadedDriveConfig;
      newConfig: LoadedDriveConfig;
    }
  | {
      kind: 'renew';
      fromVersion: number;
      /** The marker of the open re-check row. */
      stored: RecheckMarker;
      oldConfig: LoadedDriveConfig;
      newConfig: LoadedDriveConfig;
    };

/** 1 submitted application, as the port gives it (R1-92). */
export interface SourceRow {
  /** The row ID. It is the cursor of the port. */
  id: number;
  /** The application number. */
  applicationId: string;
  status: 'draft' | 'submitted';
  /** The configuration version that accepted the application. */
  configVersion: number;
  channel: 'online' | 'esahaj';
  /** 1 + the count of the edits + 1 when PRB cancelled it. */
  mark: number;
  /** PRB cancelled it. This is final: the re-check counts it and does not check it. */
  cancelled: boolean;
  /** The time of the submit or of the last edit. `null`: no date is too late. */
  at: Date | null;
  /**
   * The values for the engine with the rules of `target`. `own` is the version of the application.
   * `day`: the last day that a date can have. `null`: the row cannot be read.
   */
  valuesFor(
    own: LoadedDriveConfig,
    target: LoadedDriveConfig,
    day: string | undefined,
  ): Record<string, unknown> | null;
}

/** The marks of the applications now, by chunk (recheck-marks.ts). */
export interface SourceSums {
  count: number;
  /** The sum of the marks by chunk: the chunk of an ID is `floor((id - 1) / 1000)`. */
  sums: ReadonlyMap<number, number>;
}

/** The port to the submitted applications of a drive. It only reads. */
export interface ApplicationSource {
  /** The applications with an ID higher than `afterId`, in the order of the ID, at most `limit`. */
  page(
    driveCode: string,
    options: { afterId: number; limit: number },
  ): Promise<readonly SourceRow[]>;
  /** The applications with these IDs (at most 1000), in the order of the ID. */
  rows(driveCode: string, ids: readonly number[]): Promise<readonly SourceRow[]>;
  /** The marks of all applications of a version below `below`. `maxMs`: the most time of the read. */
  sums(driveCode: string, below: number, maxMs?: number): Promise<SourceSums>;
  /**
   * The applications of these chunks of a version below `below` whose mark is not the
   * stored one, in the order of the ID.
   */
  changed(
    driveCode: string,
    below: number,
    stored: ReadonlyMap<number, Buffer>,
  ): Promise<readonly { id: number; mark: number }[]>;
}

/** The plan that the caller of startRecheck saw (planPublish). */
export type RecheckExpectation = { kind: 'corrigendum' } | { kind: 'renew'; stored: RecheckMarker };

/** 1 entry of a re-check list. */
export type RecheckEntry =
  ({ kind: 'not_eligible' } & RecheckNotEligible) | ({ kind: 'fee_change' } & RecheckFeeChange);

/** The result of a complete run. */
export interface RecheckRun {
  /** 1 byte for each application. The counts come from it. */
  marks: MarkBytes;
  /** The last entries (at most 1000), not given to `emit`. */
  rest: RecheckEntry[];
}

/** The late applications of a list: submitted, edited or cancelled after it. */
export interface LateRun {
  /** The application numbers of all late applications. */
  changed: string[];
  entries: RecheckEntry[];
  /** All bytes of the list, with the late applications. */
  marks: MarkBytes;
  /** The chunks with a late application. */
  chunks: number[];
  /** How many of the late applications have no clear result, and how many PRB cancelled. */
  undecided: number;
  cancelled: number;
}

/** An open list with its marks, as the late check reads it. */
export interface OpenRecheckMarks {
  recheckId: string;
  marker: RecheckMarker;
  marks: MarkBytes;
}

export type RecheckState = 'awaiting_approval' | 'approved' | 'refused' | 'stale';

/** Why a run has no list. */
export type RecheckFailure =
  | 'source_unavailable'
  | 'application_unreadable'
  | 'version_unreadable'
  | 'interrupted'
  | 'version_changed'
  | 'internal';

/** The newest run of a version, when it works or when it failed. */
export interface RecheckRunView {
  state: 'running' | 'failed';
  checked: number;
  total: number;
  startedAt: Date;
  failure: RecheckFailure | null;
}

/** The newest complete re-check list of a version, with at most `limit` entries in each list. */
export interface RecheckView {
  /** The ID of the list. The approval names the list that the person saw. */
  id: string;
  fromVersion: number;
  toVersion: number;
  state: RecheckState;
  madeAt: Date;
  checked: number;
  notEligibleCount: number;
  feeChangedCount: number;
  /** Not 0 only in a list from before R1-92. */
  otherVersionCount: number;
  /** All submitted applications of the drive. `null`: a list from before R1-92 (not known). */
  total: number | null;
  /** Not checked, because PRB cancelled them. */
  cancelled: number;
  /** The new version does not refuse them, and it has no result. */
  undecided: number;
  /** Checked at the approval: they came after the list. */
  late: number;
  marker: RecheckMarker;
  notEligible: RecheckNotEligible[];
  feeChanges: RecheckFeeChange[];
}

export type CompareSections = Record<ChangeSection, ReadableChange[]>;
