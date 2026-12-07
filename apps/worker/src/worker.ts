import { createS3AuditStore, errorFields, type AuditStore } from '@prb/audit';
import { Queue, Worker, type JobSchedulerTemplateOptions } from 'bullmq';
import { Redis } from 'ioredis';
import type { DestinationStream, Logger } from 'pino';
import type { WorkerConfig } from './config.js';
import { createWorkerLogger } from './logger.js';
import { createAuditProcessor } from './processors/audit.processor.js';
import { processSystemJob } from './processors/system.processor.js';
import { AUDIT_JOBS, QUEUES } from './queues.js';

export interface WorkerOptions {
  // The BullMQ key prefix. Default: `bull`.
  prefix?: string;
  // Default true: register the 3 audit job schedulers (audit-link on the queue `audit-link`, the
  // other 2 on the queue `audit`).
  schedule?: boolean;
  // The stream of the log lines. Default: stdout.
  logStream?: DestinationStream;
  // The clock of the audit jobs. Default: the real time.
  now?: () => Date;
  // The write-once store of the audit jobs. Default: the S3 store of the settings.
  store?: AuditStore;
}

export interface RunningWorker {
  close(): Promise<void>;
}

// The jobs of a scheduler: 5 attempts, the first retry after 1 minute, then 2, 4 and 8 minutes.
// Redis keeps the last 1000 completed jobs and the last 5000 failed jobs (kept longer, for the
// diagnosis), not each job for ever.
const TEMPLATE_OPTIONS: JobSchedulerTemplateOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 60_000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

// The scheduler IDs are fixed (the job names): each worker that starts updates the same 3
// schedulers, so 2 workers make each job 1 time.
async function schedule(queue: Queue, linkQueue: Queue, config: WorkerConfig): Promise<void> {
  const template = (name: string) => ({ name, opts: TEMPLATE_OPTIONS });
  await linkQueue.upsertJobScheduler(
    AUDIT_JOBS.link,
    { every: config.audit.linkIntervalSeconds * 1000 },
    template(AUDIT_JOBS.link),
  );
  await queue.upsertJobScheduler(
    AUDIT_JOBS.dailyCopy,
    { pattern: '0 1 * * *', tz: 'Asia/Kolkata' },
    template(AUDIT_JOBS.dailyCopy),
  );
  await queue.upsertJobScheduler(
    AUDIT_JOBS.chainCheck,
    { pattern: '0 2 * * *', tz: 'Asia/Kolkata' },
    template(AUDIT_JOBS.chainCheck),
  );
}

// 1 error line for each failed attempt of an audit job (of both audit workers), so that a job that
// fails (for example because the store does not answer) is visible. Only the name and the string
// code of the error (errorFields of @prb/audit), never its message: it can hold a URL.
function logFailures(worker: Worker, logger: Logger): void {
  worker.on('failed', (job, error) => {
    logger.error(
      {
        event: 'audit_job_failed',
        job: job?.name ?? null,
        attempt: job?.attemptsMade ?? null,
        ...errorFields(error),
      },
      'audit job failed',
    );
  });
}

export async function startWorker(
  config: WorkerConfig,
  options: WorkerOptions = {},
): Promise<RunningWorker> {
  const logger = createWorkerLogger(config, options.logStream);
  // BullMQ needs maxRetriesPerRequest: null for its blocking commands.
  const connection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
  const prefix = options.prefix === undefined ? {} : { prefix: options.prefix };
  const system = new Worker(QUEUES.system, processSystemJob, { connection, ...prefix });
  const deps = {
    config,
    logger,
    store: options.store ?? createS3AuditStore(config.audit.s3),
    now: options.now,
  };
  // 2 audit workers, each 1 job at a time: the link on its own queue, so that a long chain check
  // or daily copy of the queue `audit` does not stop it.
  const audit = new Worker(
    QUEUES.audit,
    createAuditProcessor(deps, [AUDIT_JOBS.dailyCopy, AUDIT_JOBS.chainCheck]),
    { connection, concurrency: 1, ...prefix },
  );
  const link = new Worker(QUEUES.auditLink, createAuditProcessor(deps, [AUDIT_JOBS.link]), {
    connection,
    concurrency: 1,
    ...prefix,
  });
  logFailures(audit, logger);
  logFailures(link, logger);
  const queue = new Queue(QUEUES.audit, { connection, ...prefix });
  const linkQueue = new Queue(QUEUES.auditLink, { connection, ...prefix });
  // An older worker version had the scheduler audit-link on the queue `audit`: remove it, so that
  // the link does not run twice.
  await queue.removeJobScheduler(AUDIT_JOBS.link);
  if (options.schedule ?? true) await schedule(queue, linkQueue, config);
  await Promise.all([system.waitUntilReady(), audit.waitUntilReady(), link.waitUntilReady()]);
  return {
    close: async () => {
      await Promise.all([system.close(), audit.close(), link.close()]);
      await Promise.all([queue.close(), linkQueue.close()]);
      await connection.quit();
    },
  };
}
