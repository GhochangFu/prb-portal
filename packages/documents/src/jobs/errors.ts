// The errors of the document jobs (R1-17). The message of an error is its code: it never holds a
// value, a key or a part of the HTML.
import { LegacyFormError } from '../legacy/errors.js';
import { TemplateError } from '../template/render.js';

export type DocumentJobErrorCode =
  | 'bad_job_data'
  | 'drive_not_ready'
  | 'config_unreadable'
  | 'snapshot_unreadable'
  | 'template_not_found'
  | 'print_copy_missing'
  | 'print_copy_not_ready'
  | 'file_missing'
  | 'checksum_mismatch'
  | 'storage_unavailable'
  | 'render_timeout'
  | 'render_failed'
  | 'renderer_unavailable'
  | 'notify_disabled'
  | 'account_not_found'
  // The template of the drive does not render (TemplateError): each attempt fails the same way.
  | 'template_invalid'
  // The view of the application is not a submitted view (documentModelOf): it repeats too.
  | 'view_not_submitted'
  // R1-76: a template with the model 'legacy' and no APPLICATION_PDF_CHECKSUM_KEY.
  | 'checksum_key_missing'
  // R1-76: the errors of the legacy form (LegacyFormError). Each attempt fails the same way.
  | 'legacy_code_missing'
  | 'barcode_text_invalid'
  | 'checksum_input_invalid'
  | 'legacy_layout_overflow'
  // R1-76: a date or a page number of the legacy form that is not valid.
  | 'legacy_value_invalid'
  // R1-22 Q13 (b): edit_count is more than 0 and the application_edit row of that edit number is not
  // there, so the PDF cannot print the date of the edit. Each attempt reads the same rows.
  | 'edit_record_missing'
  // R1-153: the record of a draft PDF is not in the store or is not the record of its row.
  | 'draft_source_missing'
  // Each other error (for example of the database): a fixed code, never its message.
  | 'internal_error';

/** The message is the code: it never holds a value. */
export class DocumentJobError extends Error {
  readonly code: DocumentJobErrorCode;

  constructor(code: DocumentJobErrorCode) {
    super(code);
    this.name = 'DocumentJobError';
    this.code = code;
  }
}

/** The errors that a retry cannot fix: the job stops at the first attempt. */
export const PERMANENT_DOCUMENT_ERRORS = [
  'bad_job_data',
  'snapshot_unreadable',
  'template_not_found',
  'print_copy_missing',
  'checksum_mismatch',
  'account_not_found',
  'template_invalid',
  'view_not_submitted',
  'checksum_key_missing',
  'legacy_code_missing',
  'barcode_text_invalid',
  'checksum_input_invalid',
  'legacy_layout_overflow',
  'legacy_value_invalid',
  'edit_record_missing',
  'draft_source_missing',
] as const satisfies readonly DocumentJobErrorCode[];

/** True for a DocumentJobError whose code is in PERMANENT_DOCUMENT_ERRORS. */
export function isPermanentDocumentError(error: unknown): error is DocumentJobError {
  return (
    error instanceof DocumentJobError &&
    (PERMANENT_DOCUMENT_ERRORS as readonly DocumentJobErrorCode[]).includes(error.code)
  );
}

/** The DocumentJobError code of each LegacyFormError code. The field name is not copied. */
const LEGACY_CODES: Readonly<Record<LegacyFormError['code'], DocumentJobErrorCode>> = {
  legacy_code_missing: 'legacy_code_missing',
  barcode_text_invalid: 'barcode_text_invalid',
  checksum_input_invalid: 'checksum_input_invalid',
  legacy_layout_overflow: 'legacy_layout_overflow',
  date_invalid: 'legacy_value_invalid',
  page_invalid: 'legacy_value_invalid',
};

/**
 * The DocumentJobError of an error of a job: itself, `template_invalid` for a TemplateError, the
 * code of LEGACY_CODES for a LegacyFormError, `view_not_submitted` for Error('view_not_submitted')
 * of documentModelOf, else `internal_error`.
 */
export function documentJobErrorOf(error: unknown): DocumentJobError {
  if (error instanceof DocumentJobError) return error;
  if (error instanceof TemplateError) return new DocumentJobError('template_invalid');
  if (error instanceof LegacyFormError) return new DocumentJobError(LEGACY_CODES[error.code]);
  if (error instanceof Error && error.message === 'view_not_submitted') {
    return new DocumentJobError('view_not_submitted');
  }
  return new DocumentJobError('internal_error');
}
