// Jobs of the queues `file-print` and `file-print-sweep` (R1-15). The processor only calls the job
// functions of @prb/files/jobs; the job result is their return value. A job that is unknown, or
// that is not a job of the queue of the processor, fails with `unknown_job`. The error of a job
// function is thrown again as a clean error: its message is the code, never a key or an address.
// A print error that a retry cannot fix is thrown as an UnrecoverableError: 1 attempt only.
import type { AuditLogger } from '@prb/audit';
import type { FileStore } from '@prb/files';
import {
  isPermanentPrintError,
  parsePrintJobData,
  runPrintCopy,
  runPrintSweep,
} from '@prb/files/jobs';
import type { Job } from 'bullmq';
import type { WorkerConfig } from '../config.js';
import { FILE_JOBS } from '../queues.js';
import { cleanError, cleanUnrecoverableError } from './clean-error.js';

export interface FilePrintProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  store: FileStore;
  // Adds 1 job print-copy (the ID of the job comes from the data, so a job is added once), or
  // retries the failed job of that ID. False: the queue has the job already.
  add: (data: { driveCode: string; fileId: string }) => Promise<boolean>;
}

// `jobs`: the names of the jobs of the queue of this processor.
export function createFilePrintProcessor(
  deps: FilePrintProcessorDeps,
  jobs: readonly string[],
): (job: Job) => Promise<unknown> {
  const { config, logger, store, add } = deps;
  return async (job) => {
    if (jobs.includes(job.name)) {
      try {
        switch (job.name) {
          case FILE_JOBS.printCopy:
            return await runPrintCopy(
              { centralDatabaseUrl: config.centralDatabaseUrl, store, logger },
              parsePrintJobData(job.data),
              {
                jobId: job.id ?? '',
                lastAttempt: job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
              },
            );
          case FILE_JOBS.sweep:
            return await runPrintSweep(
              { centralDatabaseUrl: config.centralDatabaseUrl, logger },
              add,
            );
        }
      } catch (error) {
        // An error that a retry cannot fix (the job marked the row failed): no more attempts.
        if (isPermanentPrintError(error)) throw cleanUnrecoverableError(error);
        throw cleanError(error);
      }
    }
    throw new Error('unknown_job');
  };
}
