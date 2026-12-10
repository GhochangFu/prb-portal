// The job of the duplicate check queue (R1-08). The processor only calls runDuplicateCheckJob of
// @prb/duplicates; the job result is its return value (the sums of the run). It gets only the
// central database URL, the logger and the clock. A job with another name fails with
// `unknown_job`. The error of the job function is thrown again as a clean error: its message is
// the code.
import type { AuditLogger } from '@prb/audit';
import { runDuplicateCheckJob } from '@prb/duplicates';
import type { Job } from 'bullmq';
import type { WorkerConfig } from '../config.js';
import { DUPLICATE_JOBS } from '../queues.js';
import { cleanError } from './clean-error.js';

export interface DuplicateProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  now?: (() => Date) | undefined;
}

export function createDuplicateProcessor(
  deps: DuplicateProcessorDeps,
): (job: Job) => Promise<unknown> {
  const { config, logger, now } = deps;
  return async (job) => {
    if (job.name !== DUPLICATE_JOBS.check) throw new Error('unknown_job');
    try {
      return await runDuplicateCheckJob({
        centralDatabaseUrl: config.centralDatabaseUrl,
        logger,
        ...(now === undefined ? {} : { now }),
      });
    } catch (error) {
      throw cleanError(error);
    }
  };
}
