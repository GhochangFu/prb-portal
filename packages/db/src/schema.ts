// Kysely table types of the central database.
import type { ColumnType, Generated, GeneratedAlways } from 'kysely';

export interface DriveDatabaseTable {
  drive_code: string;
  host: string;
  port: number;
  database_name: string;
  state: 'creating' | 'ready' | 'failed';
  schema_version: string | null;
  created_at: Generated<Date>;
}

export interface SchemaMigrationTable {
  name: string;
  checksum: string;
  applied_by: Generated<string>;
  applied_at: ColumnType<Date, never, never>;
}

// The audit tables (migration 0002) accept INSERT only. The database sets the id, the stamps
// (recorded_at, db_user, txid) and the link columns (seq, prev_hash, hash, linked_at): an insert
// cannot give them, and no column can be updated. bigint columns are strings (node-pg).
type Stamp<T> = ColumnType<T, never, never>;
type InsertOnly<T> = ColumnType<T, T | undefined, never>;
// A jsonb value: the object of a row (to_jsonb) or null.
type JsonObject = Record<string, unknown>;

interface AuditCommonColumns {
  id: Stamp<string>;
  seq: Stamp<string | null>;
  prev_hash: Stamp<string | null>;
  hash: Stamp<string | null>;
  linked_at: Stamp<Date | null>;
  recorded_at: Stamp<Date>;
  db_user: Stamp<string>;
  txid: Stamp<string>;
  request_id: InsertOnly<string | null>;
  actor_id: InsertOnly<string | null>;
  ip: InsertOnly<string | null>;
  device: InsertOnly<string | null>;
  reason: InsertOnly<string | null>;
  order_no: InsertOnly<string | null>;
}

export interface AuditEventTable extends AuditCommonColumns {
  actor_role: ColumnType<string, string, never>;
  action: ColumnType<string, string, never>;
  object_type: InsertOnly<string | null>;
  object_id: InsertOnly<string | null>;
  old_value: InsertOnly<unknown>;
  new_value: InsertOnly<unknown>;
}

export interface AuditChangeTable extends AuditCommonColumns {
  actor_role: InsertOnly<string | null>;
  table_name: ColumnType<string, string, never>;
  operation: ColumnType<'INSERT' | 'UPDATE' | 'DELETE' | 'TRUNCATE', string, never>;
  row_key: InsertOnly<JsonObject | null>;
  old_row: InsertOnly<JsonObject | null>;
  new_row: InsertOnly<JsonObject | null>;
}

// One row for each daily copy of an audit table to write-once storage.
export interface AuditCopyTable {
  table_name: ColumnType<'audit_event' | 'audit_change', 'audit_event' | 'audit_change', never>;
  // node-pg returns a date as a JavaScript Date.
  day: ColumnType<Date, Date | string, never>;
  first_seq: ColumnType<string | null, string | number | bigint | null | undefined, never>;
  last_seq: ColumnType<string | null, string | number | bigint | null | undefined, never>;
  row_count: ColumnType<string, string | number | bigint, never>;
  last_hash: InsertOnly<string | null>;
  object_key: ColumnType<string, string, never>;
  object_sha256: ColumnType<string, string, never>;
  copied_at: ColumnType<Date, Date | string | undefined, never>;
}

// One row for each run of the chain check on one audit table (central database only).
export interface AuditChainCheckTable {
  id: Stamp<string>;
  database_name: ColumnType<string, string, never>;
  table_name: ColumnType<string, string, never>;
  checked_at: ColumnType<Date, Date | string | undefined, never>;
  status: ColumnType<'ok' | 'broken' | 'unavailable', 'ok' | 'broken' | 'unavailable', never>;
  checked_rows: ColumnType<string | null, string | number | bigint | null | undefined, never>;
  last_seq: ColumnType<string | null, string | number | bigint | null | undefined, never>;
  first_broken_seq: ColumnType<string | null, string | number | bigint | null | undefined, never>;
  reason: InsertOnly<string | null>;
}

export interface CentralDatabase {
  drive_database: DriveDatabaseTable;
  schema_migration: SchemaMigrationTable;
  audit_event: AuditEventTable;
  audit_change: AuditChangeTable;
  audit_copy: AuditCopyTable;
  audit_chain_check: AuditChainCheckTable;
}

// Kysely table types of a drive database.
export interface ApplicationTable {
  id: GeneratedAlways<string>;
  application_no: string;
  name: string;
  // node-pg returns a date as a JavaScript Date.
  dob: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  gender: string | null;
  caste: string | null;
  is_ex_serviceman: Generated<boolean>;
  is_civic_volunteer: Generated<boolean>;
  is_home_guard: Generated<boolean>;
  is_msp: Generated<boolean>;
  is_sports: Generated<boolean>;
  domicile_state: string | null;
  post: string | null;
  post_preferences: string[] | null;
  education_level: string | null;
  fee: string | null;
  payment_state: string | null;
  extra_fields: ColumnType<
    Record<string, unknown>,
    Record<string, unknown> | undefined,
    Record<string, unknown>
  >;
  // R1-04: the summary values. A trigger sets summary_version and changed_at.
  candidate_id: string | null;
  state: string | null;
  stage: string | null;
  district: string | null;
  summary_version: ColumnType<string, never, never>;
  changed_at: ColumnType<Date, never, never>;
  // R1-16 (lead decision L5, drive file 0011): the submit columns. Null in a row that is not
  // submitted. The JSON columns take JSON text and give the parsed value.
  config_version: number | null;
  rules_version: string | null;
  profile_snapshot: ColumnType<Record<string, unknown> | null, string | null | undefined, never>;
  place: string | null;
  declaration: ColumnType<Record<string, unknown> | null, string | null | undefined, never>;
  checklist: ColumnType<unknown[] | null, string | null | undefined, never>;
  // The copy of the 2 upload declarations of the draft (R1-60 column application_draft.declarations).
  declarations: ColumnType<Record<string, unknown> | null, string | null | undefined, never>;
  submitted_at: ColumnType<Date | null, Date | null | undefined, never>;
  // R1-22 (drive file 0018): the count of the saved edits (0 to 10). The version of the
  // application is edit_count + 1.
  edit_count: Generated<number>;
}

// R1-22 (drive file 0018): 1 row for each saved edit. prb_app can select and insert only.
export interface ApplicationEditTable {
  id: GeneratedAlways<string>;
  application_id: string;
  edit_no: number;
  from_version: number;
  to_version: number;
  config_version: number;
  old_values: ColumnType<Record<string, unknown>, string, never>; // JSON text in, object out
  new_values: ColumnType<Record<string, unknown>, string, never>; // JSON text in, object out
  edited_by: string;
  edited_at: ColumnType<Date, Date, never>;
}

export interface DriveColumnTable {
  column_name: string;
  data_type: string;
  added_by: Generated<string>;
  added_at: ColumnType<Date, never, never>;
}

// R1-14 (lead decision L1, drive file 0007): the draft of an application. 1 row for each
// candidate.
export interface ApplicationDraftTable {
  id: GeneratedAlways<string>;
  candidate_id: string;
  config_version: number;
  rules_version: string;
  field_values: ColumnType<Record<string, unknown>, string, string>; // JSON text in, object out
  saved_sections: ColumnType<string[], string[] | undefined, string[]>;
  version: Generated<number>;
  created_at: ColumnType<Date, Date, never>;
  updated_at: ColumnType<Date, Date, Date>;
  // R1-60 (lead decision L1, drive file 0010): the stored upload declarations.
  declarations: ColumnType<Record<string, unknown>, string | undefined, string>; // JSON text in, object out
  // R1-16 (drive file 0011): the lock of a submitted draft. Both are set together, only by the
  // update of the submit.
  submitted_at: ColumnType<Date | null, never, Date>;
  application_id: ColumnType<string | null, never, string>;
}

// R1-15 (lead decision L3, drive file 0008): 1 row for each upload link of a candidate.
export interface ApplicationFileTable {
  id: GeneratedAlways<string>;
  candidate_id: string;
  upload_id: string;
  slot: string;
  object_key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  config_version: number;
  state: Generated<'pending' | 'checked' | 'refused' | 'replaced'>;
  refusal_code: string | null;
  issued_at: ColumnType<Date, Date, never>;
  checked_at: Date | null;
  print_key: string | null;
  print_size_bytes: number | null;
  print_sha256: string | null;
  print_state: Generated<'none' | 'made' | 'skipped' | 'failed'>;
}

export interface ApplicationDocumentTable {
  id: GeneratedAlways<string>;
  application_id: string;
  kind: 'application_pdf';
  source_digest: string;
  template_code: string;
  template_version: number;
  language: 'en' | 'bn';
  object_key: string;
  size_bytes: number;
  sha256: string;
  made_at: ColumnType<Date, Date, never>;
  // R1-22 (drive file 0018): the edit count that the job read; 0 is the PDF of the submit.
  edit_no: ColumnType<number, number | undefined, never>;
}

export interface ApplicationMessageTable {
  id: GeneratedAlways<string>;
  application_id: string;
  kind: 'confirmation' | 'edit';
  channel: 'sms' | 'email';
  state: 'queued' | 'skipped';
  job_id: string | null;
  template_code: string;
  queued_at: ColumnType<Date, Date, never>;
  // R1-22 (drive file 0018): 0 for a confirmation; the edit number for a message of kind 'edit'.
  edit_no: ColumnType<number, number | undefined, never>;
}

// R1-17 item gate R2: the todo list of the documents sweep (filled by the trigger document_todo).
export interface DocumentTodoTable {
  application_id: string;
  kind: 'application_pdf' | 'confirmation' | 'edit_notice';
  created_at: ColumnType<Date, never, never>;
}

// R1-153 (drive file 0043): the draft PDF before the final submit (state and digest only).
export interface ApplicationDraftPdfTable {
  id: GeneratedAlways<string>;
  public_id: ColumnType<string, string, never>;
  candidate_id: ColumnType<string, string, never>;
  source_digest: ColumnType<string, string, never>;
  config_version: ColumnType<number, number, never>;
  state: 'requested' | 'made' | 'failed';
  error_code: string | null;
  requested_at: ColumnType<Date, Date, never>;
  made_at: Date | null;
  opened_at: Date | null;
  confirmed_at: Date | null;
  confirmed_kind: 'pdf' | 'preview' | null;
  removed_at: Date | null;
}

export interface DriveDatabase {
  application: ApplicationTable;
  application_draft: ApplicationDraftTable;
  application_draft_pdf: ApplicationDraftPdfTable;
  application_edit: ApplicationEditTable;
  application_file: ApplicationFileTable;
  application_document: ApplicationDocumentTable;
  application_message: ApplicationMessageTable;
  document_todo: DocumentTodoTable;
  drive_column: DriveColumnTable;
  schema_migration: SchemaMigrationTable;
  audit_event: AuditEventTable;
  audit_change: AuditChangeTable;
  audit_copy: AuditCopyTable;
}
