// The data and the options of the jobs of the queue `documents` (R1-17 lead decision L6).
import { DocumentJobError } from './errors.js';

export interface DocumentJobData {
  driveCode: string;
  applicationId: string;
}

export type DocumentJobName = 'application-pdf' | 'confirmation';

const DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;
const APPLICATION_ID = /^[0-9]{1,19}$/;

/**
 * Exactly { driveCode, applicationId }: a drive code (^[a-z][a-z0-9_]{0,52}$) and a text of 1 to
 * 19 digits. Else DocumentJobError('bad_job_data').
 */
export function parseDocumentJobData(data: unknown): DocumentJobData {
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const keys = Object.keys(data).sort();
    const { driveCode, applicationId } = data as Record<string, unknown>;
    if (
      keys.length === 2 &&
      keys[0] === 'applicationId' &&
      keys[1] === 'driveCode' &&
      typeof driveCode === 'string' &&
      DRIVE_CODE.test(driveCode) &&
      typeof applicationId === 'string' &&
      APPLICATION_ID.test(applicationId)
    ) {
      return { driveCode, applicationId };
    }
  }
  throw new DocumentJobError('bad_job_data');
}

const JOB_ID_PREFIX: Readonly<Record<DocumentJobName, string>> = {
  'application-pdf': 'pdf',
  confirmation: 'confirmation',
};

/**
 * jobId `pdf-<driveCode>-<applicationId>` or `confirmation-<driveCode>-<applicationId>` (1 job of
 * each application in the queue), 5 attempts, exponential backoff from 5000 ms. A failed job is
 * never removed (item gate run 3, G1): the sweep reads it and leaves a job of a permanent error
 * failed. A removed job would be added again by the next run of the sweep. At most 2 failed jobs
 * stay for each application.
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
  return {
    jobId: `${JOB_ID_PREFIX[job]}-${data.driveCode}-${data.applicationId}`,
    attempts: 5,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: false,
  };
}
