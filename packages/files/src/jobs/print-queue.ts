// The options of a job `print-copy` (R1-15). The API adds the job after a confirm and the sweep of
// the worker adds it again for a row with no copy. Both use this export: the job ID has the drive
// code and the row ID, so the queue keeps 1 job for each row.

/** The job options: ID print-<driveCode>-<fileId>, 5 attempts, exponential backoff from 5000 ms. */
export function printJobOptions(data: { driveCode: string; fileId: string }) {
  return {
    jobId: `print-${data.driveCode}-${data.fileId}`,
    attempts: 5,
    backoff: { type: 'exponential' as const, delay: 5000 },
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 5000 },
  };
}
