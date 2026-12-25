// The types of the publish store `@prb/drive-config/publish` (R1-29, design §8.3, §8.4): the publish
// states of a version, the refusal codes, the re-check of a corrigendum and its application port.
import type {
  CandidateResult,
  ChangeSection,
  DriveConfigResult,
  RecheckApplication,
  RecheckFeeChange,
  RecheckNotEligible,
  ReadableChange,
} from '@prb/drives';
import type { QueryExecutorProvider, Transaction } from 'kysely';
import type { CentralTables, DriveState } from '../tables.js';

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

/** The count and the highest ID of the applications that the port gives (lead decision L3). */
export interface RecheckMarker {
  count: number;
  lastId: string | null;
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

/**
 * The port to the applications of a drive (lead point 4). It gives the applications in the order
 * of `applicationId` (code units), after `afterId`, at most `limit`.
 */
export interface ApplicationSource {
  page(
    driveCode: string,
    options: { afterId: string | null; limit: number },
  ): Promise<readonly RecheckApplication[]>;
}

/** The plan that the caller of storeRecheck saw before it read the port (planPublish). */
export type RecheckExpectation = { kind: 'corrigendum' } | { kind: 'renew'; stored: RecheckMarker };

/** The complete re-check list of a corrigendum, before it is stored. */
export interface RecheckRun {
  fromVersion: number;
  toVersion: number;
  marker: RecheckMarker;
  checked: number;
  notEligible: RecheckNotEligible[];
  feeChanges: RecheckFeeChange[];
  /** The count of the applications of another configuration version. */
  otherVersion: number;
}

export type RecheckState = 'awaiting_approval' | 'approved' | 'refused' | 'stale';

/** The newest re-check list of a version, with at most `limit` entries in each list. */
export interface RecheckView {
  fromVersion: number;
  toVersion: number;
  state: RecheckState;
  madeAt: Date;
  checked: number;
  notEligibleCount: number;
  feeChangedCount: number;
  otherVersionCount: number;
  notEligible: RecheckNotEligible[];
  feeChanges: RecheckFeeChange[];
}

export type CompareSections = Record<ChangeSection, ReadableChange[]>;
