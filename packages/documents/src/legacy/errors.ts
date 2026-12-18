// The error of the legacy form (R1-76). The message of an error is its code. The error holds a
// field name, never a value: no name, date, mobile, number or key goes into an error.

export type LegacyFormErrorCode =
  | 'date_invalid'
  | 'page_invalid'
  | 'barcode_text_invalid'
  | 'checksum_input_invalid'
  | 'legacy_code_missing'
  | 'legacy_layout_overflow';

/** The message is the code. `field` is a field name, never a value. No `cause`. */
export class LegacyFormError extends Error {
  readonly code: LegacyFormErrorCode;
  readonly field: string;

  constructor(code: LegacyFormErrorCode, field: string) {
    super(code);
    this.name = 'LegacyFormError';
    this.code = code;
    this.field = field;
  }
}
