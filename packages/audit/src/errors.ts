export type AuditErrorCode =
  | 'invalid_actor_role'
  | 'invalid_action'
  | 'reason_required'
  | 'reason_too_long'
  | 'order_no_too_long'
  | 'invalid_ip';

// An error of the actor context. The message is the code: it never holds a value of the context.
export class AuditError extends Error {
  readonly code: AuditErrorCode;

  constructor(code: AuditErrorCode) {
    super(code);
    this.name = 'AuditError';
    this.code = code;
  }
}

export type AuditJobErrorCode =
  | 'bucket_not_write_once'
  | 'copy_object_differs'
  // The highest audit_copy day of a table is after the last closed day.
  | 'copy_day_after_last'
  // The manifest of the highest audit_copy day of a table is not in the store, or its lastSeq or
  // sha256 is not that of the audit_copy row.
  | 'copy_manifest_mismatch'
  // A linked row has a linked_at that a Date cannot hold (infinity, a year after 9999).
  | 'linked_at_invalid'
  // A run in which at least 1 table failed (finding I1): thrown after the info line of the run.
  | 'tables_failed'
  // The anchor object of a run is over MAX_ANCHOR_BYTES: the check would not read it.
  | 'anchor_too_large'
  // An anchor of a run has a database name that the check would not read (DATABASE_NAME).
  | 'anchor_database_invalid'
  // The lock timeout of the anchor job is not an integer from 1 to 600000 ms.
  | 'anchor_lock_timeout_invalid';

// An error of an audit job. The message is the code: it never holds a key, a URL or a value.
export class AuditJobError extends Error {
  readonly code: AuditJobErrorCode;

  constructor(code: AuditJobErrorCode) {
    super(code);
    this.name = 'AuditJobError';
    this.code = code;
  }
}
