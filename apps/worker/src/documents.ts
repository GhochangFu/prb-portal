// The document workers (R1-17 lead decisions L1, L6): 1 worker on `documents` (the jobs
// application-pdf, confirmation and, R1-22, edit-notice, 2 jobs at a time), 1 on
// `draft-documents` (the draft PDF of R1-153, 4 jobs at a time) and 1 on `documents-sweep`. The renderer is
// the Chromium renderer of the settings (the browser starts at the first job). It renders 2 PDFs at a
// time, a waiting draft first (R1-155, render-turns.ts). The confirmation
// job adds its messages with the notifier of @prb/notify on the queue `notification`. Without the
// file settings it starts nothing and writes 1 warn line.
import { errorFields } from '@prb/audit';
import { createChromiumRenderer } from '@prb/documents';
import {
  documentJobOptions,
  draftPdfJobOptions,
  PERMANENT_DOCUMENT_ERRORS,
  type DocumentJobData,
  type DraftPdfJobData,
} from '@prb/documents/jobs';
import type { FileStore } from '@prb/files';
import {
  createNotifier,
  openNotificationQueue,
  type Notifier,
  type TemplateRegistry,
} from '@prb/notify';
import type { BullmqTelemetry } from '@prb/telemetry';
import { Queue, Worker, type JobSchedulerTemplateOptions } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { WorkerConfig } from './config.js';
import { createDocumentsProcessor } from './processors/documents.processor.js';
import {
  DOCUMENT_JOBS,
  DOCUMENTS_SWEEP_INTERVAL_MS,
  DRAFT_PDF_JOBS,
  DRAFT_PDF_SWEEP_INTERVAL_MS,
  QUEUES,
} from './queues.js';
import { createRenderTurns } from './render-turns.js';
import type { WorkerOptions } from './worker.js';

/** R1-155: the renders at a time, and the drafts in a row that can pass a waiting final PDF. */
const RENDER_TURNS = { slots: 2, draftsInRow: 3 };

/** The failed reasons (the codes) of a job that a retry cannot fix. */
const PERMANENT: ReadonlySet<string> = new Set(PERMANENT_DOCUMENT_ERRORS);

export interface Documents {
  workers: Worker[];
  queues: Queue[];
  /** Closes the renderer and the notification queue (a renderer of the options stays open). */
  close(): Promise<void>;
  /** Registers the scheduler of the sweep. */
  schedule(): Promise<void>;
}

/** null (with the warn line documents_worker_disabled) when config.files is null. */
export function startDocuments(
  config: WorkerConfig,
  options: WorkerOptions,
  context: {
    connection: Redis;
    logger: Logger;
    common: { prefix?: string; telemetry?: BullmqTelemetry };
    /** The store of the print worker (undefined when config.files is null). */
    store: FileStore | undefined;
    templates: TemplateRegistry;
    /** The options of the jobs of the sweep scheduler (1 attempt). */
    sweepTemplate: JobSchedulerTemplateOptions;
    /** The line of each failed attempt (logFailures of worker.ts), except the expected errors. */
    logFailures: (worker: Worker, expected?: (error: Error) => boolean) => void;
  },
): Documents | null {
  const { connection, logger, common, store } = context;
  if (config.files === null || store === undefined) {
    logger.warn(
      { event: 'documents_worker_disabled' },
      'documents worker disabled: FILES_S3_BUCKET is not set',
    );
    return null;
  }
  const renderer =
    options.pdfRenderer ??
    createChromiumRenderer({
      ...(config.documents.chromiumPath === undefined
        ? {}
        : { executablePath: config.documents.chromiumPath }),
      timeoutMs: config.documents.renderTimeoutMs,
    });
  const notify = config.notify;
  let notificationQueue: Queue | undefined;
  let notifier: Notifier | null = null;
  if (notify !== null) {
    const queue = openNotificationQueue({ connection, ...common });
    notificationQueue = queue;
    notifier = createNotifier({
      queue: { add: (name, data, jobOptions) => queue.add(name, data, jobOptions) },
      jobKey: notify.notifyJobKey,
      attempts: notify.attempts,
      backoffMs: notify.backoffMs,
      templates: context.templates,
    });
  }
  const documentsQueue = new Queue(QUEUES.documents, { connection, ...common });
  const sweepQueue = new Queue(QUEUES.documentsSweep, { connection, ...common });
  // The application still has no row (or fewer than 2 message rows). A failed job of its ID: retry
  // it with all its attempts, unless it failed with a permanent error (its failedReason is the
  // code; item gate run 3, G1): a retry cannot fix it, so it stays failed and nothing runs or logs
  // again. A failed job is never removed (documentJobOptions), so the sweep keeps seeing it. A
  // completed job of its ID ran before the application was ready (for example before the payment
  // was complete): replace it. BullMQ does not add a job with an ID that it keeps, so a plain add
  // would do nothing.
  const adder =
    (
      name:
        | typeof DOCUMENT_JOBS.applicationPdf
        | typeof DOCUMENT_JOBS.confirmation
        | typeof DOCUMENT_JOBS.editNotice,
    ) =>
    async (data: DocumentJobData): Promise<boolean> => {
      const jobOptions = documentJobOptions(name, data);
      const job = await documentsQueue.getJob(jobOptions.jobId);
      if (job === undefined) {
        await documentsQueue.add(name, data, jobOptions);
        return true;
      }
      if (await job.isFailed()) {
        if (PERMANENT.has(job.failedReason)) return false;
        await job.retry('failed', { resetAttemptsMade: true, resetAttemptsStarted: true });
        return true;
      }
      if (await job.isCompleted()) {
        await job.remove();
        await documentsQueue.add(name, data, jobOptions);
        return true;
      }
      return false;
    };
  const draftQueue = new Queue(QUEUES.draftDocuments, { connection, ...common });
  // A job of a request that is still `requested`: BullMQ does not add an ID that it keeps, so a
  // finished job is replaced.
  const addDraftPdf = async (data: DraftPdfJobData): Promise<boolean> => {
    const jobOptions = draftPdfJobOptions(data);
    const job = await draftQueue.getJob(jobOptions.jobId);
    if (job !== undefined) {
      if (!(await job.isFailed()) && !(await job.isCompleted())) return false;
      await job.remove();
    }
    await draftQueue.add(DRAFT_PDF_JOBS.make, data, jobOptions);
    return true;
  };
  const turns = createRenderTurns(renderer, RENDER_TURNS);
  const deps = {
    config,
    logger,
    store,
    renderer: turns.final,
    notifier,
    add: {
      pdf: adder(DOCUMENT_JOBS.applicationPdf),
      confirmation: adder(DOCUMENT_JOBS.confirmation),
      editNotice: adder(DOCUMENT_JOBS.editNotice),
      draftPdf: addDraftPdf,
    },
  };
  const documents = new Worker(
    QUEUES.documents,
    createDocumentsProcessor(deps, [
      DOCUMENT_JOBS.applicationPdf,
      DOCUMENT_JOBS.confirmation,
      DOCUMENT_JOBS.editNotice,
    ]),
    { connection, concurrency: 2, ...common },
  );
  const sweep = new Worker(
    QUEUES.documentsSweep,
    createDocumentsProcessor(deps, [DOCUMENT_JOBS.sweep, DRAFT_PDF_JOBS.sweep]),
    { connection, concurrency: 1, ...common },
  );
  const drafts = new Worker(
    QUEUES.draftDocuments,
    createDocumentsProcessor({ ...deps, renderer: turns.draft }, [DRAFT_PDF_JOBS.make]),
    { connection, concurrency: 4, ...common },
  );
  // The wait for the print copy is no failure: the job writes application_pdf_waiting (info).
  const waits = (error: Error) => errorFields(error).errorCode === 'print_copy_not_ready';
  context.logFailures(documents, waits);
  context.logFailures(drafts, waits);
  context.logFailures(sweep);
  return {
    workers: [documents, drafts, sweep],
    queues: [documentsQueue, draftQueue, sweepQueue],
    close: async () => {
      try {
        await notificationQueue?.close();
      } finally {
        if (options.pdfRenderer === undefined) await renderer.close();
      }
    },
    // 1 attempt: the next run of the scheduler is the retry.
    schedule: async () => {
      await sweepQueue.upsertJobScheduler(
        DOCUMENT_JOBS.sweep,
        { every: DOCUMENTS_SWEEP_INTERVAL_MS },
        { name: DOCUMENT_JOBS.sweep, opts: context.sweepTemplate },
      );
      await sweepQueue.upsertJobScheduler(
        DRAFT_PDF_JOBS.sweep,
        { every: DRAFT_PDF_SWEEP_INTERVAL_MS },
        { name: DRAFT_PDF_JOBS.sweep, opts: context.sweepTemplate },
      );
    },
  };
}
