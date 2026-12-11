// The options and the job ID of a print job: the API and the sweep of the worker use the same
// export, so the queue adds 1 job for each row.
import { describe, expect, it } from 'vitest';
import { printJobOptions } from '../src/jobs/index.js';

describe('printJobOptions', () => {
  it('gate E1: gives the job ID print-<driveCode>-<fileId> and the retry options', () => {
    expect(printJobOptions({ driveCode: 'drive_a', fileId: '42' })).toStrictEqual({
      jobId: 'print-drive_a-42',
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    });
  });
});
