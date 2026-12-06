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
  // A run in which at least 1 table failed (finding I1): thrown after the info line of the run.
  | 'tables_failed';

// An error of an audit job. The message is the code: it never holds a key, a URL or a value.
export class AuditJobError extends Error {
  readonly code: AuditJobErrorCode;

  constructor(code: AuditJobErrorCode) {
    super(code);
    this.name = 'AuditJobError';
    this.code = code;
  }
}
