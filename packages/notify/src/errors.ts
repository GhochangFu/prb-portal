export type NotifyErrorCode =
  | 'invalid_purpose'
  | 'invalid_channel'
  | 'invalid_recipient'
  | 'invalid_code'
  | 'invalid_ip'
  | 'unknown_template'
  | 'template_channel_mismatch'
  | 'missing_template_variable'
  | 'unknown_template_variable'
  | 'invalid_template_variable'
  | 'template_without_dlt_id'
  | 'invalid_dlt_template_id'
  | 'invalid_dlt_header'
  | 'duplicate_template'
  | 'duplicate_dlt_template_id'
  | 'template_variable_mismatch'
  | 'invalid_job_payload';

// An error of the notify code. The message is the code: it never holds a value of a caller.
export class NotifyError extends Error {
  readonly code: NotifyErrorCode;
  // A template code of the registry, never a value of a caller.
  readonly template?: string;

  constructor(code: NotifyErrorCode, template?: string) {
    super(code);
    this.name = 'NotifyError';
    this.code = code;
    if (template !== undefined) this.template = template;
  }
}

// An adapter error that a later try can correct (for example, a timeout). The job tries again.
// The message is of the adapter: never log it.
export class TransientSendError extends Error {
  readonly code = 'transient_send_error';

  constructor(message?: string) {
    super(message);
    this.name = 'TransientSendError';
  }
}

// An adapter error that a later try cannot correct (for example, a refused address). The job
// stops. The message is of the adapter: never log it.
export class PermanentSendError extends Error {
  readonly code = 'permanent_send_error';

  constructor(message?: string) {
    super(message);
    this.name = 'PermanentSendError';
  }
}
