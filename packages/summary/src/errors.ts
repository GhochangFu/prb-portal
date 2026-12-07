export type SummaryErrorCode =
  | 'invalid_drive_code'
  | 'drive_not_found'
  | 'drive_not_ready'
  | 'invalid_summary_payload'
  | 'invalid_job_data'
  | 'invalid_batch_size';

// An error of the summary code. The message is the code: it never holds a value.
export class SummaryError extends Error {
  readonly code: SummaryErrorCode;

  constructor(code: SummaryErrorCode) {
    super(code);
    this.name = 'SummaryError';
    this.code = code;
  }
}

export type SummaryJobErrorCode =
  // A run in which at least 1 drive failed: thrown after the info line of the run.
  'drives_failed';

export class SummaryJobError extends Error {
  readonly code: SummaryJobErrorCode;

  constructor(code: SummaryJobErrorCode) {
    super(code);
    this.name = 'SummaryJobError';
    this.code = code;
  }
}
