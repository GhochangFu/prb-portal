// The errors of the document jobs (R1-17). The message of an error is its code: it never holds a
// value, a key or a part of the HTML.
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
] as const satisfies readonly DocumentJobErrorCode[];

/** True for a DocumentJobError whose code is in PERMANENT_DOCUMENT_ERRORS. */
export function isPermanentDocumentError(error: unknown): error is DocumentJobError {
  return (
    error instanceof DocumentJobError &&
    (PERMANENT_DOCUMENT_ERRORS as readonly DocumentJobErrorCode[]).includes(error.code)
  );
}

/**
 * The DocumentJobError of an error of a job: itself, `template_invalid` for a TemplateError,
 * `view_not_submitted` for Error('view_not_submitted') of documentModelOf, else `internal_error`.
 */
export function documentJobErrorOf(error: unknown): DocumentJobError {
  if (error instanceof DocumentJobError) return error;
  if (error instanceof TemplateError) return new DocumentJobError('template_invalid');
  if (error instanceof Error && error.message === 'view_not_submitted') {
    return new DocumentJobError('view_not_submitted');
  }
  return new DocumentJobError('internal_error');
}
