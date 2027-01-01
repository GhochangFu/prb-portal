// The Kysely table types of the central database prb_central: the columns that this package reads
// and writes. The tables are made by the migrations of @prb/db.
import type { ColumnType } from 'kysely';

/** The state of a drive in the drive list (R1-02). */
export type DriveState = 'creating' | 'ready' | 'failed';

/** The drive list (`drive_database`). */
export interface DriveDatabaseTable {
  drive_code: string;
  state: DriveState;
}

/** The record of each configuration version of a drive (`drive_config_version`, insert only). */
export interface DriveConfigVersionTable {
  drive_code: string;
  version: number;
  content_hash: string;
  content: string;
  rules_version: string;
  recorded_at: ColumnType<Date, never, never>;
  recorded_by: ColumnType<string, never, never>;
}

/** The test candidate file of each version (`drive_config_test_set`, insert only). */
export interface DriveConfigTestSetTable {
  drive_code: string;
  version: number;
  candidates: string;
  open_points: string | null;
  recorded_at: ColumnType<Date, never, never>;
}

/** The publish state of each prepared version (`drive_config_publish`, R1-29). */
export interface DriveConfigPublishTable {
  drive_code: string;
  version: number;
  state: string;
  content_hash: string;
  prepared_by: string;
  prepared_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  refusal_reason: string | null;
  published_by: string | null;
  published_at: Date | null;
  live_at: Date | null;
  superseded_at: Date | null;
  withdrawn_by: string | null;
  withdrawn_at: Date | null;
  withdrawal_reason: string | null;
  /** All persons who ever prepared, approved or published the version (0038). */
  persons: ColumnType<string[], never, never>;
}

/** Each re-check list of a corrigendum (`drive_config_recheck`, R1-29). */
export interface DriveConfigRecheckTable {
  id: ColumnType<string, never, never>;
  drive_code: string;
  from_version: number;
  to_version: number;
  state: string;
  made_at: Date;
  checked: number;
  not_eligible: number;
  fee_changed: number;
  other_version: number;
  marker_count: number;
  marker_last_id: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  reason: string | null;
  /** `null`: a list from before R1-92. */
  total: number | null;
  cancelled: number;
  undecided: number;
  late: number;
  /** bigint: pg gives a text. */
  marker_sum: string;
  heartbeat_at: Date | null;
  failure: string | null;
}

/** The entries of a re-check list (`drive_config_recheck_item`, R1-29). */
export interface DriveConfigRecheckItemTable {
  recheck_id: string;
  application_id: string;
  kind: 'not_eligible' | 'fee_change';
  status: 'draft' | 'submitted';
  channel: 'online' | 'esahaj' | null;
  age_result: string | null;
  failed_rules: unknown;
  /** bigint: pg gives a text. */
  old_fee_paise: string | null;
  old_fee_code: string | null;
  new_fee_paise: string | null;
  new_fee_code: string | null;
  difference_paise: string | null;
  /** R1-92: no longer true after the check of a late application. */
  dropped: boolean;
}

/** The marks of the applications of a list (`drive_config_recheck_mark`, R1-92). */
export interface DriveConfigRecheckMarkTable {
  recheck_id: string;
  chunk: number;
  marks: Buffer;
}

/** The state of a draft (R1-108). */
export type DraftState = 'open' | 'sent' | 'recorded' | 'discarded';

/** The drafts of a drive configuration (`drive_config_draft`, R1-108). */
export interface DriveConfigDraftTable {
  id: ColumnType<string, never, never>;
  drive_code: string;
  version: number;
  state: ColumnType<DraftState, never, DraftState>;
  revision: ColumnType<number, never, number>;
  config: string;
  source_drive_code: string;
  source_version: number;
  source_content_hash: string;
  created_by: string;
  created_at: ColumnType<Date, never, never>;
  updated_by: string;
  updated_at: ColumnType<Date, never, Date>;
}

/** The test candidate file of each draft (`drive_config_draft_test_set`). */
export interface DriveConfigDraftTestSetTable {
  draft_id: string;
  candidates: string;
  open_points: string | null;
}

/** Each person who made or saved a draft (`drive_config_draft_writer`): a trigger writes it. */
export interface DriveConfigDraftWriterTable {
  draft_id: ColumnType<string, never, never>;
  staff_id: ColumnType<string, never, never>;
  added_at: ColumnType<Date, never, never>;
}

/** The state of a request to record a version (R1-108). */
export type RequestState = 'queued' | 'running' | 'recorded' | 'refused' | 'failed' | 'cancelled';

/** Why a request is `refused` or `failed`: the closed list of 0038. */
export type ResultCode =
  | 'draft_not_sent'
  | 'content_too_large'
  | 'content_changed'
  | 'requester_not_allowed'
  | 'drive_code_reserved'
  | 'not_editable_changed'
  | 'invalid_config'
  | 'test_candidates_missing'
  | 'test_candidates_failed'
  | 'check_timeout'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'version_conflict'
  | 'version_gap'
  | 'too_many_attempts';

/** Each send of a draft (`drive_config_record_request`). The admin group writes only the state. */
export interface DriveConfigRecordRequestTable {
  id: ColumnType<string, never, never>;
  draft_id: ColumnType<string, string, never>;
  drive_code: ColumnType<string, string, never>;
  version: ColumnType<number, number, never>;
  draft_revision: ColumnType<number, number, never>;
  content_hash: ColumnType<string, string, never>;
  candidates_hash: ColumnType<string, string, never>;
  open_points_hash: ColumnType<string | null, string | null, never>;
  requested_by: ColumnType<string, string, never>;
  requested_at: ColumnType<Date, never, never>;
  reason: ColumnType<string, string, never>;
  state: ColumnType<RequestState, never, RequestState>;
  attempts: ColumnType<number, never, number>;
  next_attempt_at: ColumnType<Date, never, Date>;
  claimed_at: ColumnType<Date | null, never, Date | null>;
  finished_at: ColumnType<Date | null, never, Date | null>;
  result_code: ColumnType<ResultCode | null, never, ResultCode | null>;
  expected_version: ColumnType<number | null, never, number | null>;
}

/** 1 row for each alert and each super admin (`drive_config_alert`): triggers insert it. */
export interface DriveConfigAlertTable {
  id: ColumnType<string, never, never>;
  kind: ColumnType<'recorded' | 'published', never, never>;
  drive_code: ColumnType<string, never, never>;
  version: ColumnType<number, never, never>;
  staff_id: ColumnType<string, never, never>;
  created_at: ColumnType<Date, never, never>;
  processed_at: ColumnType<Date | null, never, Date>;
}

export interface CentralTables {
  drive_database: DriveDatabaseTable;
  drive_config_version: DriveConfigVersionTable;
  drive_config_test_set: DriveConfigTestSetTable;
  drive_config_publish: DriveConfigPublishTable;
  drive_config_recheck: DriveConfigRecheckTable;
  drive_config_recheck_item: DriveConfigRecheckItemTable;
  drive_config_recheck_mark: DriveConfigRecheckMarkTable;
  drive_config_draft: DriveConfigDraftTable;
  drive_config_draft_test_set: DriveConfigDraftTestSetTable;
  drive_config_draft_writer: DriveConfigDraftWriterTable;
  drive_config_record_request: DriveConfigRecordRequestTable;
  drive_config_alert: DriveConfigAlertTable;
}
