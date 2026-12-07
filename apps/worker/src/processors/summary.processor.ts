// Jobs of the summary queues. The processor only calls the job functions of @prb/summary; the job
// result is their return value. They get only the central database URL, the batch size of the
// settings and the test hooks. A job that is unknown, or that is not a job of the queue of the
// processor, fails with `unknown_job`. The error of a job function (also a bad job data of the
// rebuild) is thrown again as a clean error: its message is the code.
import type { AuditLogger } from '@prb/audit';
import {
  parseRebuildJobData,
  runDriveStatistics,
  runSummaryCopy,
  runSummaryRebuild,
  type SummaryHooks,
  type SummaryJobDeps,
} from '@prb/summary';
import type { Job } from 'bullmq';
import type { WorkerConfig } from '../config.js';
import { SUMMARY_JOBS } from '../queues.js';
import { cleanError } from './clean-error.js';

export interface SummaryProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  hooks?: SummaryHooks | undefined; // test option
}

// `jobs`: the names of the jobs of the queue of this processor.
export function createSummaryProcessor(
  deps: SummaryProcessorDeps,
  jobs: readonly string[],
): (job: Job) => Promise<unknown> {
  const { config, logger, hooks } = deps;
  const base: SummaryJobDeps = {
    centralDatabaseUrl: config.centralDatabaseUrl,
    logger,
    batchSize: config.summary.batchSize,
    ...(hooks === undefined ? {} : { hooks }),
  };
  return async (job) => {
    if (jobs.includes(job.name)) {
      try {
        switch (job.name) {
          case SUMMARY_JOBS.copy:
            return await runSummaryCopy(base);
          case SUMMARY_JOBS.statistics:
            return await runDriveStatistics(base);
          case SUMMARY_JOBS.rebuild:
            return await runSummaryRebuild(base, parseRebuildJobData(job.data));
        }
      } catch (error) {
        throw cleanError(error);
      }
    }
    throw new Error('unknown_job');
  };
}
