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
