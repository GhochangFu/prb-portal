import { describe, expect, it } from 'vitest';
import {
  DocumentJobError,
  isPermanentDocumentError,
  PERMANENT_DOCUMENT_ERRORS,
} from '../src/jobs/errors.js';
import { documentJobOptions, parseDocumentJobData } from '../src/jobs/queue.js';

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DocumentJobError);
    const jobError = error as DocumentJobError;
    expect(jobError.message).toBe(jobError.code);
    return jobError.code;
  }
  return undefined;
}

describe('parseDocumentJobData', () => {
  it('TC-R1-17-57 the job data has exactly a drive code and a number', () => {
    expect(parseDocumentJobData({ driveCode: 'drive_a', applicationId: '7' })).toEqual({
      driveCode: 'drive_a',
      applicationId: '7',
    });
    expect(
      parseDocumentJobData({ applicationId: '9223372036854775807', driveCode: 'wbp_cons_2024' }),
    ).toEqual({ driveCode: 'wbp_cons_2024', applicationId: '9223372036854775807' });
    const bad: unknown[] = [
      { driveCode: 'drive_a', applicationId: '1; drop table application_document' },
      { driveCode: 'drive_a', applicationId: "' or 1=1 --" },
      { driveCode: 'drive_a', applicationId: '' },
      { driveCode: 'drive_a', applicationId: 1 },
      { driveCode: 'drive_a', applicationId: '1'.repeat(20) },
      { driveCode: "wbp_cons_2024'; --", applicationId: '1' },
      { driveCode: '../central', applicationId: '1' },
      { driveCode: '', applicationId: '1' },
      { driveCode: 'drive_a' },
      { applicationId: '1' },
      null,
      [],
      'drive_a',
    ];
    for (const data of bad) {
      expect(
        codeOf(() => parseDocumentJobData(data)),
        JSON.stringify(data),
      ).toBe('bad_job_data');
    }
  });

  it('TC-R1-17-58 an extra key is refused', () => {
    for (const data of [
      { driveCode: 'drive_a', applicationId: '7', recipient: '9000000000' },
      { driveCode: 'drive_a', applicationId: '7', applicationVersion: 7 },
    ]) {
      expect(codeOf(() => parseDocumentJobData(data))).toBe('bad_job_data');
    }
  });

  it('TC-R1-17-54 the job options', () => {
    const data = { driveCode: 'drive_a', applicationId: '7' };
    expect(documentJobOptions('application-pdf', data)).toEqual({
      jobId: 'pdf-drive_a-7',
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    });
    expect(documentJobOptions('confirmation', data).jobId).toBe('confirmation-drive_a-7');
  });

  it('TC-R1-17-56 a job error holds only its code', () => {
    const error = new DocumentJobError('render_failed');
    expect(error.name).toBe('DocumentJobError');
    expect(error.message).toBe('render_failed');
    expect(error.cause).toBeUndefined();
    expect(isPermanentDocumentError(error)).toBe(false);
    for (const code of PERMANENT_DOCUMENT_ERRORS) {
      expect(isPermanentDocumentError(new DocumentJobError(code))).toBe(true);
    }
    expect(isPermanentDocumentError(new Error('bad_job_data'))).toBe(false);
  });
});
