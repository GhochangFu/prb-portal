// Jobs of the queue `audit`. The processor only calls the job functions of @prb/audit; the job
// result is their return value. They get only the central database URL of the settings. An
// unknown job fails with `unknown_job`.
import {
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

export function createAuditProcessor(deps: AuditProcessorDeps): (job: Job) => Promise<unknown> {
  const { config, logger, store, now } = deps;
  const base: AuditJobDeps = {
    centralDatabaseUrl: config.centralDatabaseUrl,
    logger,
    ...(now === undefined ? {} : { now }),
  };
  return async (job) => {
    switch (job.name) {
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
        throw new Error('unknown_job');
    }
  };
}
