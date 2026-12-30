// Jobs of the queues `documents`, `documents-sweep` (R1-17) and `draft-documents` (R1-153). The processor only calls the job
// functions of @prb/documents/jobs; the job result is their return value. A job that is unknown,
// or that is not a job of the queue of the processor, fails with `unknown_job`. The error of a job
// function is thrown again as a clean error: its message is the code, never a value, a key or a
// part of the HTML. A document error that a retry cannot fix is thrown as an UnrecoverableError:
// 1 attempt only.
import type { FileStore } from '@prb/files';
import type { PdfRenderer } from '@prb/documents';
import {
  isPermanentDocumentError,
  parseDocumentJobData,
  parseDraftPdfJobData,
  runApplicationPdf,
  runConfirmation,
  runDocumentsSweep,
  runDraftPdf,
  runDraftPdfSweep,
  runEditNotice,
  type DocumentJobData,
  type DocumentsLogger,
  type DraftPdfJobData,
} from '@prb/documents/jobs';
import type { Notifier } from '@prb/notify';
import type { Job } from 'bullmq';
import type { WorkerConfig } from '../config.js';
import { DOCUMENT_JOBS, DRAFT_PDF_JOBS } from '../queues.js';
import { cleanError, cleanUnrecoverableError } from './clean-error.js';

export interface DocumentsProcessorDeps {
  config: WorkerConfig;
  logger: DocumentsLogger;
  store: FileStore;
  renderer: PdfRenderer;
  // Null: the notification settings are not set (the job confirmation fails with notify_disabled,
  // and the sweep adds no confirmation job).
  notifier: Notifier | null;
  // Add 1 job (the ID of the job comes from the data), or retry or replace the job of that ID.
  // False: the queue has the job already.
  add: {
    pdf: (data: DocumentJobData) => Promise<boolean>;
    confirmation: (data: DocumentJobData) => Promise<boolean>;
    editNotice: (data: DocumentJobData) => Promise<boolean>;
    draftPdf: (data: DraftPdfJobData) => Promise<boolean>;
  };
}

// `jobs`: the names of the jobs of the queue of this processor.
export function createDocumentsProcessor(
  deps: DocumentsProcessorDeps,
  jobs: readonly string[],
): (job: Job) => Promise<unknown> {
  const { config, logger, store, renderer, notifier, add } = deps;
  const centralDatabaseUrl = config.centralDatabaseUrl;
  return async (job) => {
    if (jobs.includes(job.name)) {
      const run = {
        jobId: job.id ?? '',
        lastAttempt: job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
      };
      try {
        switch (job.name) {
          case DOCUMENT_JOBS.applicationPdf:
            return await runApplicationPdf(
              {
                centralDatabaseUrl,
                store,
                renderer,
                logger,
                checksumKey: config.documents.checksumKey,
              },
              parseDocumentJobData(job.data),
              run,
            );
          case DOCUMENT_JOBS.confirmation:
            return await runConfirmation(
              { centralDatabaseUrl, notifier, logger },
              parseDocumentJobData(job.data),
              run,
            );
          case DOCUMENT_JOBS.editNotice:
            return await runEditNotice(
              { centralDatabaseUrl, notifier, logger },
              parseDocumentJobData(job.data),
              run,
            );
          case DOCUMENT_JOBS.sweep:
            return await runDocumentsSweep(
              { centralDatabaseUrl, logger, confirmations: notifier !== null },
              add,
            );
          case DRAFT_PDF_JOBS.make:
            return await runDraftPdf(
              { centralDatabaseUrl, store, renderer, logger },
              parseDraftPdfJobData(job.data),
              run,
            );
          case DRAFT_PDF_JOBS.sweep:
            return await runDraftPdfSweep(
              { centralDatabaseUrl, store, logger },
              add.draftPdf,
              run.jobId,
            );
        }
      } catch (error) {
        // An error that a retry cannot fix (for example bad job data): no more attempts.
        if (isPermanentDocumentError(error)) throw cleanUnrecoverableError(error);
        throw cleanError(error);
      }
    }
    throw new Error('unknown_job');
  };
}
