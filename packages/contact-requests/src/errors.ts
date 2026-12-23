// The errors of the contact requests (R1-105). No error holds a value of a request: no contact
// value, no proof reference and no text of a person.

// The error names of the state functions of 0031_contact_request.sql, without 'contact_request_'.
export const CONTACT_REQUEST_ERROR_CODES = [
  'bad_input',
  'staff_not_found',
  'candidate_not_found',
  'daily_limit',
  'open',
  'not_open',
  'email_required',
  'not_warned',
  'too_early',
  'expired',
  'value_changed',
] as const;
export type ContactRequestErrorCode = (typeof CONTACT_REQUEST_ERROR_CODES)[number];

// A state function refused the call. The message is 'contact_request_<code>'.
export class ContactRequestError extends Error {
  readonly code: ContactRequestErrorCode;

  constructor(code: ContactRequestErrorCode) {
    super(`contact_request_${code}`);
    this.name = 'ContactRequestError';
    this.code = code;
  }
}

// The create body is not valid. The message is 'bad_request'. It does not say which value is bad.
export class ContactRequestInputError extends Error {
  constructor() {
    super('bad_request');
    this.name = 'ContactRequestInputError';
  }
}
