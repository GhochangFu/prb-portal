import {
  AUDIT_ANCHOR_JOB,
  AUDIT_ANCHOR_QUEUE,
  createS3AuditStore,
  errorFields,
  type AuditStore,
} from '@prb/audit';
import {
  NOTIFICATION_JOB,
  TEMPLATES,
  createAdapters,
  createNotifier,
  openNotificationQueue,
  startNotificationWorker,
  templatesFor,
  unregisteredSmsCodes,
  validateTemplates,
  type EmailAdapter,
  type SmsAdapter,
  type TemplateRegistry,
} from '@prb/notify';
import type { PdfRenderer } from '@prb/documents';
import { createFileStore, type FileStore } from '@prb/files';
import { printJobOptions } from '@prb/files/jobs';
import type { SummaryHooks } from '@prb/summary';
import type { BullmqTelemetry, Telemetry } from '@prb/telemetry';
import { Queue, Worker, type JobSchedulerTemplateOptions } from 'bullmq';
import { Redis } from 'ioredis';
import type { DestinationStream, Logger } from 'pino';
import type { WorkerConfig } from './config.js';
import { startDocuments } from './documents.js';
import { createWorkerLogger } from './logger.js';
import { createAuditProcessor } from './processors/audit.processor.js';
import { createDriveAlertProcessor } from './processors/drive-alert.processor.js';
import { createDuplicateProcessor } from './processors/duplicate.processor.js';
import { createFilePrintProcessor } from './processors/file-print.processor.js';
import { createHoldProcessor } from './processors/hold.processor.js';
import { createSummaryProcessor } from './processors/summary.processor.js';
import { processSystemJob } from './processors/system.processor.js';
import {
  AUDIT_JOBS,
  DOCUMENT_JOBS,
  DRIVE_ALERT_INTERVAL_MS,
  DRIVE_ALERT_JOBS,
  DUPLICATE_CHECK_INTERVAL_MS,
  DUPLICATE_JOBS,
  FILE_JOBS,
  FILE_PRINT_SWEEP_INTERVAL_MS,
  HOLD_CHECK_INTERVAL_MS,
  HOLD_JOBS,
  QUEUES,
  SUMMARY_JOBS,
} from './queues.js';

export interface WorkerOptions {
  // The BullMQ key prefix. Default: `bull`.
  prefix?: string;
  // Default true: register the 4 audit job schedulers (audit-link on the queue `audit-link`,
  // audit-anchor on the queue `audit-anchor`, the other 2 on the queue `audit`) and the 2 summary
  // job schedulers (summary-copy and drive-statistics, each on its queue), and the scheduler of
  // the duplicate check (duplicate-check, each 5 s), and the scheduler of the hold re-check
  // (hold-check, each 5 s; R1-68), and the scheduler of the alerts to the super admins
  // (drive-alert, each 60 s; R1-108).
  schedule?: boolean;
  // The stream of the log lines. Default: stdout.
  logStream?: DestinationStream;
  // The clock of the audit jobs and of the notification worker. Default: the real time.
  now?: () => Date;
  // The write-once store of the audit jobs. Default: the S3 store of the settings.
  store?: AuditStore;
  // Test option: the hooks of the summary jobs.
  summaryHooks?: SummaryHooks;
  // Test options: the send adapters of the notification worker. Default: the adapters of the
  // settings (createAdapters of @prb/notify).
  smsAdapter?: SmsAdapter;
  emailAdapter?: EmailAdapter;
  // Test option: the template registry. Default: templatesFor(OTP_TTL_SECONDS) of @prb/notify, so
  // the OTP e-mails say the minutes of the setting (owner review 2 M6); TEMPLATES with no notify
  // settings.
  templates?: TemplateRegistry;
  // Test option: the file store of the print worker. Default: the store of the file settings.
  fileStore?: FileStore;
  // Test option: the PDF renderer of the document jobs. Default: the Chromium renderer of the
  // settings (R1-17).
  pdfRenderer?: PdfRenderer;
  // The telemetry handle of the worker (R1-40): the job spans and the job metric. Default: none.
  telemetry?: Telemetry;
}

export interface RunningWorker {
  close(): Promise<void>;
}

// The jobs of a scheduler: 5 attempts, the first retry after 1 minute, then 2, 4 and 8 minutes.
// Redis keeps the last 1000 completed jobs and the last 5000 failed jobs (kept longer, for the
// diagnosis), not each job for ever.
// A scheduled job starts its own trace (omitContext, planner decision P10): the next job of a
// scheduler is added in the span of the job before it.
const TEMPLATE_OPTIONS: JobSchedulerTemplateOptions = {
  attempts: 5,
  telemetry: { omitContext: true },
  backoff: { type: 'exponential', delay: 60_000 },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

// The scheduler IDs are fixed (the job names): each worker that starts updates the same 4
// schedulers, so 2 workers make each job 1 time. The anchor runs at minute 5 of each IST hour.
async function schedule(
  queue: Queue,
  linkQueue: Queue,
  anchorQueue: Queue,
  config: WorkerConfig,
): Promise<void> {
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
  await anchorQueue.upsertJobScheduler(
    AUDIT_ANCHOR_JOB,
    { pattern: '5 * * * *', tz: 'Asia/Kolkata' },
    template(AUDIT_ANCHOR_JOB),
  );
}

// The jobs of a summary scheduler: 1 attempt, because the next run of the scheduler is the retry
// (each 5 s for the copy, each minute for the statistics). Redis keeps the same counts of finished
// jobs as for the audit jobs.
const SUMMARY_TEMPLATE_OPTIONS: JobSchedulerTemplateOptions = {
  attempts: 1,
  telemetry: { omitContext: true },
  removeOnComplete: { count: 1000 },
  removeOnFail: { count: 5000 },
};

// The scheduler IDs are fixed (the job names), as for the audit jobs. summary-rebuild gets no
// scheduler: it runs on demand only.
async function scheduleSummary(
  copyQueue: Queue,
  statisticsQueue: Queue,
  config: WorkerConfig,
): Promise<void> {
  const template = (name: string) => ({ name, opts: SUMMARY_TEMPLATE_OPTIONS });
  await copyQueue.upsertJobScheduler(
    SUMMARY_JOBS.copy,
    { every: config.summary.copyIntervalSeconds * 1000 },
    template(SUMMARY_JOBS.copy),
  );
  await statisticsQueue.upsertJobScheduler(
    SUMMARY_JOBS.statistics,
    { every: 60_000 },
    template(SUMMARY_JOBS.statistics),
  );
}

// 1 error line for each failed attempt of a job of the worker (`event`: audit_job_failed,
// summary_job_failed, duplicate_job_failed, hold_job_failed, file_print_job_failed,
// documents_job_failed or drive_alert_job_failed), so that a job that fails (for example because the store does not answer)
// is visible. Only the name and the string code of the error (errorFields of @prb/audit), never
// its message: it can hold a URL.
function logFailures(
  worker: Worker,
  logger: Logger,
  kind: 'audit' | 'summary' | 'duplicate' | 'hold' | 'file_print' | 'documents' | 'drive_alert',
  expected: (error: Error) => boolean = () => false,
): void {
  worker.on('failed', (job, error) => {
    // An expected wait (for example print_copy_not_ready) writes its own info line at the check.
    if (expected(error)) return;
    logger.error(
      {
        event: `${kind}_job_failed`,
        job: job?.name ?? null,
        attempt: job?.attemptsMade ?? null,
        ...errorFields(error),
      },
      `${kind} job failed`,
    );
  });
}

// The notification worker (design 18): the adapters of the options or of the settings. It writes
// its own log lines (no logFailures): the processor logs each failure with its code. Without the
// notify settings (no adapter setting), it starts no worker and writes 1 warn line: the jobs of
// the queue `notification` then wait.
async function startNotification(
  config: WorkerConfig,
  options: WorkerOptions,
  context: {
    connection: Redis;
    prefix: { prefix?: string };
    logger: Logger;
    templates: TemplateRegistry;
    telemetry: { telemetry?: BullmqTelemetry };
  },
): Promise<{ close(): Promise<void> }> {
  if (config.notify === null) {
    context.logger.warn(
      { event: 'notification_worker_disabled' },
      'notification worker disabled: SMS_ADAPTER and EMAIL_ADAPTER are not set',
    );
    return { close: () => Promise.resolve() };
  }
  // Owner decision O7: the fake and memory senders on a system that is not development or test.
  // 1 warn line at each start, so that the operator sees that no real message goes out.
  if (config.notify.allowFakeSenders) {
    context.logger.warn(
      {
        event: 'notification_fake_senders_enabled',
        smsAdapter: config.notify.smsAdapter,
        emailAdapter: config.notify.emailAdapter,
      },
      'notification_fake_senders_enabled',
    );
  }
  // R1-110: the relay adapter refuses the SMS templates that wait for approval. 1 warn line at each
  // start, with their codes. The worker starts.
  const templateCodes = unregisteredSmsCodes(context.templates);
  if (config.notify.smsAdapter === 'relay' && templateCodes.length > 0) {
    context.logger.warn(
      { event: 'sms_templates_not_registered', templateCodes },
      'sms_templates_not_registered',
    );
  }
  const adapters = createAdapters(config.notify);
  try {
    const worker = await startNotificationWorker({
      connection: context.connection,
      ...context.prefix,
      centralDatabaseUrl: config.centralDatabaseUrl,
      config: config.notify,
      logger: context.logger,
      sms: options.smsAdapter ?? adapters.sms,
      email: options.emailAdapter ?? adapters.email,
      templates: context.templates,
      ...context.telemetry,
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    return {
      close: async () => {
        try {
          await worker.close();
        } finally {
          adapters.close();
        }
      },
    };
  } catch (error) {
    adapters.close();
    throw error;
  }
}

interface FilePrint {
  workers: Worker[];
  queues: Queue[];
  // The file store of the print worker; the document jobs use it too.
  store: FileStore;
  // Closes the store of the settings (a store of the options stays open).
  closeStore(): void;
  // Registers the scheduler of the sweep.
  schedule(): Promise<void>;
}

// The print worker (R1-15): 1 worker on `file-print` (2 jobs at a time) and 1 on
// `file-print-sweep`. Without the file settings it starts nothing and writes 1 warn line.
function startFilePrint(
  config: WorkerConfig,
  options: WorkerOptions,
  context: {
    connection: Redis;
    logger: Logger;
    common: { prefix?: string; telemetry?: BullmqTelemetry };
  },
): FilePrint | null {
  const { connection, logger, common } = context;
  if (config.files === null) {
    logger.warn(
      { event: 'file_print_worker_disabled' },
      'file print worker disabled: FILES_S3_BUCKET is not set',
    );
    return null;
  }
  const store =
    options.fileStore ??
    createFileStore(config.files, { requestTimeoutMs: 30_000, maxAttempts: 3 });
  const printQueue = new Queue(QUEUES.filePrint, { connection, ...common });
  const sweepQueue = new Queue(QUEUES.filePrintSweep, { connection, ...common });
  // The row has print_state none. A failed job of its ID failed before it could mark the row (for
  // example the drive database did not answer): retry it with all its attempts. BullMQ does not
  // add a job with an ID that it keeps, so a plain add would do nothing.
  // The options and the job ID are the ones of the API (printJobOptions of @prb/files/jobs).
  const add = async (data: { driveCode: string; fileId: string }): Promise<boolean> => {
    const options = printJobOptions(data);
    const job = await printQueue.getJob(options.jobId);
    if (job === undefined) {
      await printQueue.add(FILE_JOBS.printCopy, data, options);
      return true;
    }
    if (await job.isFailed()) {
      await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
      return true;
    }
    return false;
  };
  const deps = { config, logger, store, add };
  const print = new Worker(
    QUEUES.filePrint,
    createFilePrintProcessor(deps, [FILE_JOBS.printCopy]),
    { connection, concurrency: 2, ...common },
  );
  const sweep = new Worker(
    QUEUES.filePrintSweep,
    createFilePrintProcessor(deps, [FILE_JOBS.sweep]),
    { connection, concurrency: 1, ...common },
  );
  logFailures(print, logger, 'file_print');
  logFailures(sweep, logger, 'file_print');
  return {
    workers: [print, sweep],
    queues: [printQueue, sweepQueue],
    store,
    closeStore: () => {
      if (options.fileStore === undefined) store.close();
    },
    // 1 attempt: the next run of the scheduler is the retry.
    schedule: async () => {
      await sweepQueue.upsertJobScheduler(
        FILE_JOBS.sweep,
        { every: FILE_PRINT_SWEEP_INTERVAL_MS },
        { name: FILE_JOBS.sweep, opts: SUMMARY_TEMPLATE_OPTIONS },
      );
    },
  };
}

interface DriveAlert {
  worker: Worker;
  queues: Queue[];
  // Registers the scheduler of the job.
  schedule(): Promise<void>;
}

// The worker of the alerts to the super admins (R1-108), 1 job at a time, with its own notifier: it
// needs no file settings. Without the notify settings it starts nothing and writes 1 warn line: the
// alert rows of the database then wait.
function startDriveAlert(
  config: WorkerConfig,
  options: WorkerOptions,
  context: {
    connection: Redis;
    logger: Logger;
    common: { prefix?: string; telemetry?: BullmqTelemetry };
    templates: TemplateRegistry;
  },
): DriveAlert | null {
  const { connection, logger, common, templates } = context;
  const { notify, centralDatabaseUrl } = config;
  if (notify === null) {
    logger.warn(
      { event: 'drive_alert_disabled' },
      'drive alerts disabled: SMS_ADAPTER and EMAIL_ADAPTER are not set',
    );
    return null;
  }
  const notifications = openNotificationQueue({ connection, ...common });
  const notifier = createNotifier({
    queue: { add: (name, data, jobOptions) => notifications.add(name, data, jobOptions) },
    jobKey: notify.notifyJobKey,
    attempts: notify.attempts,
    backoffMs: notify.backoffMs,
    templates,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  const queue = new Queue(QUEUES.driveAlert, { connection, ...common });
  const worker = new Worker(
    QUEUES.driveAlert,
    createDriveAlertProcessor({ centralDatabaseUrl, logger, notifier }),
    { connection, concurrency: 1, ...common },
  );
  logFailures(worker, logger, 'drive_alert');
  return {
    worker,
    queues: [queue, notifications],
    // 1 attempt: the next run of the scheduler is the retry.
    schedule: async () => {
      await queue.upsertJobScheduler(
        DRIVE_ALERT_JOBS.send,
        { every: DRIVE_ALERT_INTERVAL_MS },
        { name: DRIVE_ALERT_JOBS.send, opts: SUMMARY_TEMPLATE_OPTIONS },
      );
    },
  };
}

export async function startWorker(
  config: WorkerConfig,
  options: WorkerOptions = {},
): Promise<RunningWorker> {
  // A bad template (for example an SMS template without a DLT template ID) stops the start before
  // a connection or a worker is made.
  const templates =
    options.templates ??
    (config.notify === null ? TEMPLATES : templatesFor(config.notify.otpTtlSeconds));
  validateTemplates(templates);
  const logger = createWorkerLogger(config, options.logStream);
  // The Redis of the queues (design §15). BullMQ needs maxRetriesPerRequest: null for its
  // blocking commands. The worker opens no client on REDIS_URL.
  const connection = new Redis(config.redisQueueUrl, { maxRetriesPerRequest: null });
  // The job names of the worker: another job name is `other` in the spans and the metric.
  const bullmq = options.telemetry?.bullmq({
    jobNames: [
      'system.ping',
      ...Object.values(AUDIT_JOBS),
      AUDIT_ANCHOR_JOB,
      ...Object.values(SUMMARY_JOBS),
      ...Object.values(DUPLICATE_JOBS),
      ...Object.values(HOLD_JOBS),
      ...Object.values(FILE_JOBS),
      ...Object.values(DOCUMENT_JOBS),
      ...Object.values(DRIVE_ALERT_JOBS),
      NOTIFICATION_JOB,
    ],
  });
  const telemetry = bullmq === undefined ? {} : { telemetry: bullmq };
  const prefix = options.prefix === undefined ? {} : { prefix: options.prefix };
  // The options of each Worker and Queue of this file: the prefix and the telemetry adapter.
  const common = { ...prefix, ...telemetry };
  const system = new Worker(QUEUES.system, processSystemJob, { connection, ...common });
  const deps = {
    config,
    logger,
    store: options.store ?? createS3AuditStore(config.audit.s3),
    now: options.now,
  };
  // 3 audit workers, each 1 job at a time: the link on its own queue, so that a long chain check
  // or daily copy of the queue `audit` does not stop it.
  const audit = new Worker(
    QUEUES.audit,
    createAuditProcessor(deps, [AUDIT_JOBS.dailyCopy, AUDIT_JOBS.chainCheck]),
    { connection, concurrency: 1, ...common },
  );
  const link = new Worker(QUEUES.auditLink, createAuditProcessor(deps, [AUDIT_JOBS.link]), {
    connection,
    concurrency: 1,
    ...common,
  });
  // The hourly anchor has its own queue too: a long chain check or daily copy must not stop the
  // anchor of an hour. The names are in @prb/audit until queues.ts can change (R1-41, D10).
  const anchor = new Worker(AUDIT_ANCHOR_QUEUE, createAuditProcessor(deps, [AUDIT_ANCHOR_JOB]), {
    connection,
    concurrency: 1,
    ...common,
  });
  logFailures(audit, logger, 'audit');
  logFailures(link, logger, 'audit');
  logFailures(anchor, logger, 'audit');
  // 3 summary workers, each 1 job at a time and each on its own queue, so that a long rebuild does
  // not stop the copy or the statistics.
  const summaryDeps = { config, logger, hooks: options.summaryHooks };
  const summaryWorker = (queue: string, job: string): Worker => {
    const worker = new Worker(queue, createSummaryProcessor(summaryDeps, [job]), {
      connection,
      concurrency: 1,
      ...common,
    });
    logFailures(worker, logger, 'summary');
    return worker;
  };
  const summary = [
    summaryWorker(QUEUES.summaryCopy, SUMMARY_JOBS.copy),
    summaryWorker(QUEUES.driveStatistics, SUMMARY_JOBS.statistics),
    summaryWorker(QUEUES.summaryRebuild, SUMMARY_JOBS.rebuild),
  ];
  // 1 duplicate check worker, 1 job at a time (R1-08).
  const duplicate = new Worker(
    QUEUES.duplicateCheck,
    createDuplicateProcessor({ config, logger, now: options.now }),
    { connection, concurrency: 1, ...common },
  );
  logFailures(duplicate, logger, 'duplicate');
  // 1 hold re-check worker, 1 job at a time (R1-68).
  const hold = new Worker(
    QUEUES.holdCheck,
    createHoldProcessor({ config, logger, now: options.now }),
    { connection, concurrency: 1, ...common },
  );
  logFailures(hold, logger, 'hold');
  const filePrint = startFilePrint(config, options, { connection, logger, common });
  // The document jobs (R1-17) with the store of the print worker.
  const documents = startDocuments(config, options, {
    connection,
    logger,
    common,
    store: filePrint?.store,
    templates,
    sweepTemplate: SUMMARY_TEMPLATE_OPTIONS,
    logFailures: (worker, expected) => {
      logFailures(worker, logger, 'documents', expected);
    },
  });
  const driveAlert = startDriveAlert(config, options, { connection, logger, common, templates });
  const workers = [
    system,
    audit,
    link,
    anchor,
    ...summary,
    duplicate,
    hold,
    ...(filePrint?.workers ?? []),
    ...(documents?.workers ?? []),
    ...(driveAlert === null ? [] : [driveAlert.worker]),
  ];
  const queue = new Queue(QUEUES.audit, { connection, ...common });
  const linkQueue = new Queue(QUEUES.auditLink, { connection, ...common });
  const anchorQueue = new Queue(AUDIT_ANCHOR_QUEUE, { connection, ...common });
  const copyQueue = new Queue(QUEUES.summaryCopy, { connection, ...common });
  const statisticsQueue = new Queue(QUEUES.driveStatistics, { connection, ...common });
  // The queue summary-rebuild needs no Queue object here: it has no scheduler.
  const duplicateQueue = new Queue(QUEUES.duplicateCheck, { connection, ...common });
  const holdQueue = new Queue(QUEUES.holdCheck, { connection, ...common });
  const queues = [
    queue,
    linkQueue,
    anchorQueue,
    copyQueue,
    statisticsQueue,
    duplicateQueue,
    holdQueue,
    ...(filePrint?.queues ?? []),
    ...(documents?.queues ?? []),
    ...(driveAlert?.queues ?? []),
  ];
  // An older worker version had the scheduler audit-link on the queue `audit`: remove it, so that
  // the link does not run twice.
  await queue.removeJobScheduler(AUDIT_JOBS.link);
  if (options.schedule ?? true) {
    await schedule(queue, linkQueue, anchorQueue, config);
    await scheduleSummary(copyQueue, statisticsQueue, config);
    // 1 attempt: the next run of the scheduler is the retry.
    await duplicateQueue.upsertJobScheduler(
      DUPLICATE_JOBS.check,
      { every: DUPLICATE_CHECK_INTERVAL_MS },
      { name: DUPLICATE_JOBS.check, opts: SUMMARY_TEMPLATE_OPTIONS },
    );
    await holdQueue.upsertJobScheduler(
      HOLD_JOBS.check,
      { every: HOLD_CHECK_INTERVAL_MS },
      { name: HOLD_JOBS.check, opts: SUMMARY_TEMPLATE_OPTIONS },
    );
    await filePrint?.schedule();
    await documents?.schedule();
    await driveAlert?.schedule();
  }
  const close = async (): Promise<void> => {
    await Promise.all(workers.map((worker) => worker.close()));
    await Promise.all(queues.map((q) => q.close()));
    try {
      await documents?.close();
    } finally {
      await connection.quit();
      filePrint?.closeStore();
    }
  };
  let notification: { close(): Promise<void> };
  try {
    notification = await startNotification(config, options, {
      connection,
      prefix,
      logger,
      templates,
      telemetry,
    });
  } catch (error) {
    await close();
    throw error;
  }
  await Promise.all(workers.map((worker) => worker.waitUntilReady()));
  return {
    // The rest closes also when the close of the notification worker fails. The error goes to
    // the caller.
    close: async () => {
      try {
        await notification.close();
      } finally {
        await close();
      }
    },
  };
}
