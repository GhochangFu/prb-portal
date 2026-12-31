// The data and the options of the jobs of the queue `documents` (R1-17 lead decision L6; R1-22
// item plan P18, P19: the edit number of an edit). It is also the entry ./queue of @prb/documents
// for the API (R1-155), so it loads no renderer and no database code.
import { DocumentJobError } from './errors.js';

/** The queue of the application PDFs and the messages. */
export const DOCUMENTS_QUEUE = 'documents';
export const APPLICATION_PDF_JOB = 'application-pdf';

export interface DocumentJobData {
  driveCode: string;
  applicationId: string;
  /** R1-22: the edit number (1 to 10) of the job of an edit. Absent for the submit. */
  editNo?: number;
}

export type DocumentJobName = typeof APPLICATION_PDF_JOB | 'confirmation' | 'edit-notice';

const DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;
const APPLICATION_ID = /^[0-9]{1,19}$/;
const EDIT_NO_MIN = 1;
const EDIT_NO_MAX = 10;

function isEditNo(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= EDIT_NO_MIN &&
    value <= EDIT_NO_MAX
  );
}

/**
 * Exactly { driveCode, applicationId } or these 2 keys and editNo: a drive code
 * (^[a-z][a-z0-9_]{0,52}$), a text of 1 to 19 digits and an integer from 1 to 10. Else
 * DocumentJobError('bad_job_data').
 */
export function parseDocumentJobData(data: unknown): DocumentJobData {
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const keys = Object.keys(data).sort();
    const { driveCode, applicationId, editNo } = data as Record<string, unknown>;
    const withEdit = keys.length === 3 && keys[2] === 'editNo';
    if (
      (keys.length === 2 || withEdit) &&
      keys[0] === 'applicationId' &&
      keys[1] === 'driveCode' &&
      typeof driveCode === 'string' &&
      DRIVE_CODE.test(driveCode) &&
      typeof applicationId === 'string' &&
      APPLICATION_ID.test(applicationId)
    ) {
      if (!withEdit) return { driveCode, applicationId };
      if (isEditNo(editNo)) return { driveCode, applicationId, editNo };
    }
  }
  throw new DocumentJobError('bad_job_data');
}

const JOB_ID_PREFIX: Readonly<Record<DocumentJobName, string>> = {
  'application-pdf': 'pdf',
  confirmation: 'confirmation',
  'edit-notice': 'edit-notice',
};

/**
 * jobId `pdf-<driveCode>-<applicationId>`, `confirmation-<driveCode>-<applicationId>` (1 job of
 * each application in the queue); for an edit (R1-22 P18, P19) `pdf-<driveCode>-<applicationId>-e<n>`
 * and `edit-notice-<driveCode>-<applicationId>-e<n>`, so a completed or failed job of an earlier
 * version never blocks the job of the edit. The job `edit-notice` needs editNo (else
 * DocumentJobError('bad_job_data')); the job `confirmation` has no edit number. 5 attempts,
 * exponential backoff from 5000 ms. A failed job is never removed (item gate run 3, G1): the sweep
 * reads it and leaves a job of a permanent error failed. A removed job would be added again by the
 * next run of the sweep.
 */
export function documentJobOptions(
  job: DocumentJobName,
  data: DocumentJobData,
): {
  jobId: string;
  attempts: number;
  backoff: { type: 'exponential'; delay: number };
  removeOnComplete: { count: number };
  removeOnFail: false;
} {
  const base = `${JOB_ID_PREFIX[job]}-${data.driveCode}-${data.applicationId}`;
  let jobId = base;
  if (job === 'edit-notice') {
    if (data.editNo === undefined) throw new DocumentJobError('bad_job_data');
    jobId = `${base}-e${String(data.editNo)}`;
  } else if (job === 'application-pdf' && data.editNo !== undefined) {
    jobId = `${base}-e${String(data.editNo)}`;
  }
  return {
    jobId,
    attempts: 5,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: false,
  };
}
