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
  | 'dlt_registration_mismatch'
  | 'invalid_template_fixed_value'
  | 'missing_expiry_time'
  | 'invalid_job_payload'
  | 'invalid_job_id';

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

// The codes of a permanent send error. smtp_tls_required: the email server has no TLS, and the
// settings require it (owner decision O15). zeptomail_key_refused: the provider answered 401.
// zeptomail_unexpected_answer: a 2xx answer without the success code. A retry could send the
// message again. sms_relay_ip_refused: the relay answered 403, because the IP address of the worker
// is not on its list. sms_relay_not_accepted: a 2xx answer that is not OK. A retry could send the
// message again. sms_relay_number_failed: the status is OK, but the state of the number is not
// success. sms_template_not_registered: the template is not registered, or its header is not the
// registered header.
export type PermanentSendCode =
  | 'permanent_send_error'
  | 'smtp_tls_required'
  | 'zeptomail_key_refused'
  | 'zeptomail_unexpected_answer'
  | 'sms_relay_ip_refused'
  | 'sms_relay_not_accepted'
  | 'sms_relay_number_failed'
  | 'sms_template_not_registered';

// An adapter error that a later try cannot correct (for example, a refused address). The job
// stops, and the code goes to the error_code of its notification_log row. The message is of the
// adapter: never log it.
export class PermanentSendError extends Error {
  readonly code: PermanentSendCode;

  constructor(message?: string, code: PermanentSendCode = 'permanent_send_error') {
    super(message);
    this.name = 'PermanentSendError';
    this.code = code;
  }
}
