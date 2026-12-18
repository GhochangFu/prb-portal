import { describe, expect, it } from 'vitest';
import {
  DocumentJobError,
  documentJobErrorOf,
  isPermanentDocumentError,
  PERMANENT_DOCUMENT_ERRORS,
} from '../src/jobs/errors.js';
import { documentJobOptions, parseDocumentJobData } from '../src/jobs/queue.js';
import { LegacyFormError } from '../src/legacy/errors.js';
import { TemplateError } from '../src/template/render.js';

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
      // A failed job stays (item gate run 3, G1): the sweep sees it and does not add it again.
      removeOnFail: false,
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

  it('TC-R1-17-21 an error that repeats at each attempt gives a permanent code', () => {
    const template = documentJobErrorOf(new TemplateError('missing_value', 'applicationNo'));
    expect(template.code).toBe('template_invalid');
    expect(template.message).toBe('template_invalid');
    expect(isPermanentDocumentError(template)).toBe(true);
    const view = documentJobErrorOf(new Error('view_not_submitted'));
    expect(view.code).toBe('view_not_submitted');
    expect(isPermanentDocumentError(view)).toBe(true);
    const known = new DocumentJobError('render_failed');
    expect(documentJobErrorOf(known)).toBe(known);
    const other = documentJobErrorOf(new Error('connect ECONNREFUSED 127.0.0.1:5432'));
    expect(other.code).toBe('internal_error');
    expect(isPermanentDocumentError(other)).toBe(false);
    expect(documentJobErrorOf('view_not_submitted').code).toBe('internal_error');
  });

  it('TC-R1-76-36 each LegacyFormError gives a permanent job code with no field name', () => {
    const cases = [
      ['legacy_code_missing', 'legacy_code_missing'],
      ['barcode_text_invalid', 'barcode_text_invalid'],
      ['checksum_input_invalid', 'checksum_input_invalid'],
      ['legacy_layout_overflow', 'legacy_layout_overflow'],
      ['date_invalid', 'legacy_value_invalid'],
      ['page_invalid', 'legacy_value_invalid'],
    ] as const;
    for (const [legacy, code] of cases) {
      const error = documentJobErrorOf(new LegacyFormError(legacy, 'serviceGroup'));
      expect(error.code).toBe(code);
      expect(error.message).toBe(code);
      expect(String(error)).not.toContain('serviceGroup');
      expect(isPermanentDocumentError(error)).toBe(true);
    }
    expect(isPermanentDocumentError(new DocumentJobError('checksum_key_missing'))).toBe(true);
  });
});
