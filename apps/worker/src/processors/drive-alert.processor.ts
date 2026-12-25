// The job of the queue drive-alert (R1-108). The processor only calls runDriveAlertJob; the job
// result is its return value (the counts of the run). A job with another name fails with
// `unknown_job`. The error of the job function is thrown again as a clean error: its message is
// the code.
import type { Job } from 'bullmq';
import { runDriveAlertJob, type DriveAlertDeps } from '../drive-alert.js';
import { DRIVE_ALERT_JOBS } from '../queues.js';
import { cleanError } from './clean-error.js';

export function createDriveAlertProcessor(deps: DriveAlertDeps): (job: Job) => Promise<unknown> {
  return async (job) => {
    if (job.name !== DRIVE_ALERT_JOBS.send) throw new Error('unknown_job');
    try {
      return await runDriveAlertJob(deps);
    } catch (error) {
      throw cleanError(error);
    }
  };
}
