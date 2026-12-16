// The job of the hold re-check queue (R1-68). The processor only calls runHoldCheckJob of
// @prb/holds; the job result is its return value (the sums of the run). It gets only the central
// database URL, the logger and the clock. A job with another name fails with `unknown_job`. The
// error of the job function is thrown again as a clean error: its message is the code.
import type { AuditLogger } from '@prb/audit';
import { runHoldCheckJob } from '@prb/holds';
import type { Job } from 'bullmq';
import type { WorkerConfig } from '../config.js';
import { HOLD_JOBS } from '../queues.js';
import { cleanError } from './clean-error.js';

export interface HoldProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  now?: (() => Date) | undefined;
}

export function createHoldProcessor(deps: HoldProcessorDeps): (job: Job) => Promise<unknown> {
  const { config, logger, now } = deps;
  return async (job) => {
    if (job.name !== HOLD_JOBS.check) throw new Error('unknown_job');
    try {
      return await runHoldCheckJob({
        centralDatabaseUrl: config.centralDatabaseUrl,
        logger,
        ...(now === undefined ? {} : { now }),
      });
    } catch (error) {
      throw cleanError(error);
    }
  };
}
