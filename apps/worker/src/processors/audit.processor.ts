// Jobs of the audit queues. The processor only calls the job functions of @prb/audit; the job
// result is their return value. They get only the central database URL of the settings. A job
// that is unknown, or that is not a job of the queue of the processor, fails with `unknown_job`. The error of a job function is thrown again as a clean
// error (cheap fix 1): BullMQ keeps failedReason and stacktrace in Redis, and the message of the
// error can hold a URL or a key.
import {
  errorFields,
  runAuditChainCheck,
  runAuditDailyCopy,
  runAuditLink,
  type AuditJobDeps,
  type AuditLogger,
  type AuditStore,
} from '@prb/audit';
import type { Job } from 'bullmq';
import type { WorkerConfig } from '../config.js';
import { AUDIT_JOBS } from '../queues.js';

export interface AuditProcessorDeps {
  config: WorkerConfig;
  logger: AuditLogger;
  store: AuditStore;
  now?: (() => Date) | undefined; // the clock of the jobs; default: the real time
}

// An error with only the name and the string code of the error; its message is the code, else
// the name. The worker logs the same name and code (audit_job_failed).
class CleanJobError extends Error {
  readonly code?: string;

  constructor(name: string, code: string | undefined) {
    super(code ?? name);
    this.name = name;
    if (code !== undefined) this.code = code;
  }
}

function cleanError(error: unknown): CleanJobError {
  const { errorName, errorCode } = errorFields(error);
  return new CleanJobError(errorName, errorCode);
}

// `jobs`: the names of the jobs of the queue of this processor.
export function createAuditProcessor(
  deps: AuditProcessorDeps,
  jobs: readonly string[],
): (job: Job) => Promise<unknown> {
  const { config, logger, store, now } = deps;
  const base: AuditJobDeps = {
    centralDatabaseUrl: config.centralDatabaseUrl,
    logger,
    ...(now === undefined ? {} : { now }),
  };
  const run = (name: string): Promise<unknown> | undefined => {
    switch (name) {
      case AUDIT_JOBS.link:
        return runAuditLink(base);
      case AUDIT_JOBS.chainCheck:
        return runAuditChainCheck({
          ...base,
          unlinkedMaxAgeMinutes: config.audit.unlinkedMaxAgeMinutes,
          store,
        });
      case AUDIT_JOBS.dailyCopy:
        return runAuditDailyCopy({ ...base, store, retentionDays: config.audit.retentionDays });
      default:
        return undefined;
    }
  };
  return async (job) => {
    const running = jobs.includes(job.name) ? run(job.name) : undefined;
    if (running === undefined) throw new Error('unknown_job');
    try {
      return await running;
    } catch (error) {
      throw cleanError(error);
    }
  };
}
