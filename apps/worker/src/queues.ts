import { NOTIFICATION_QUEUE } from '@prb/notify';

// The names of the BullMQ queues. Later items add their queues here. The link job has its own
// queue: a long chain check or daily copy of the queue `audit` must not stop the link. Each
// summary job has its own queue too: a long rebuild must not stop the copy or the statistics. The
// queue `notification` has the name of @prb/notify: the API adds its jobs (plan change P8).
import {
  APPLICATION_PDF_JOB,
  DOCUMENTS_QUEUE,
  DRAFT_PDF_JOB,
  DRAFT_PDF_QUEUE,
} from '@prb/documents/jobs';

export const QUEUES = {
  system: 'system',
  audit: 'audit',
  auditLink: 'audit-link',
  summaryCopy: 'summary-copy',
  driveStatistics: 'drive-statistics',
  summaryRebuild: 'summary-rebuild',
  notification: NOTIFICATION_QUEUE,
  duplicateCheck: 'duplicate-check',
  holdCheck: 'hold-check',
  filePrint: 'file-print',
  filePrintSweep: 'file-print-sweep',
  documents: DOCUMENTS_QUEUE,
  documentsSweep: 'documents-sweep',
  draftDocuments: DRAFT_PDF_QUEUE,
  driveAlert: 'drive-alert',
} as const;

// The audit jobs: audit-link on the queue `audit-link`, the other 2 on the queue `audit`. Each
// name is also the ID of its job scheduler.
export const AUDIT_JOBS = {
  link: 'audit-link',
  chainCheck: 'audit-chain-check',
  dailyCopy: 'audit-daily-copy',
} as const;

// The summary jobs, each on the queue with the same name. The names of summary-copy and
// drive-statistics are also the IDs of their job schedulers. summary-rebuild runs on demand only.
export const SUMMARY_JOBS = {
  copy: 'summary-copy',
  statistics: 'drive-statistics',
  rebuild: 'summary-rebuild',
} as const;

// The duplicate check job (R1-08), on the queue with the same name. The name is also the ID of its
// job scheduler, which runs it each DUPLICATE_CHECK_INTERVAL_MS.
export const DUPLICATE_JOBS = { check: 'duplicate-check' } as const;
export const DUPLICATE_CHECK_INTERVAL_MS = 5000;

// The hold re-check job (R1-68), on the queue with the same name. The name is also the ID of its
// job scheduler, which runs it each HOLD_CHECK_INTERVAL_MS.
export const HOLD_JOBS = { check: 'hold-check' } as const;
export const HOLD_CHECK_INTERVAL_MS = 5000;

// The print copy jobs of the uploaded files (R1-15): print-copy on the queue `file-print` (the API
// and the sweep add it) and the sweep on the queue `file-print-sweep`. The name of the sweep is
// also the ID of its job scheduler. The sweep adds the jobs that the API could not add.
export const FILE_JOBS = { printCopy: 'print-copy', sweep: 'file-print-sweep' } as const;
export const FILE_PRINT_SWEEP_INTERVAL_MS = 60_000;

// The document jobs (R1-17 lead decision L6): application-pdf and confirmation on the queue
// `documents`, and the sweep on the queue `documents-sweep`. The name of the sweep is also the ID
// of its job scheduler. The submit in the API also adds application-pdf (R1-155); the
// sweep adds each lost job and is the only trigger of the others. R1-22 (item plan P19):
// edit-notice, the SMS and the e-mail after an edit.
export const DOCUMENT_JOBS = {
  applicationPdf: APPLICATION_PDF_JOB,
  confirmation: 'confirmation',
  editNotice: 'edit-notice',
  sweep: 'documents-sweep',
} as const;
export const DOCUMENTS_SWEEP_INTERVAL_MS = 60_000;

// The draft PDF before the submit (R1-153): the API adds draft-pdf to its own queue
// `draft-documents`. The sweep is on the queue `documents-sweep`; its name is also the ID of its
// job scheduler.
export const DRAFT_PDF_JOBS = { make: DRAFT_PDF_JOB, sweep: 'draft-pdf-sweep' } as const;
export const DRAFT_PDF_SWEEP_INTERVAL_MS = 30_000;

// The alerts to the super admins (R1-108), on the queue with the same name. The name is also the ID
// of its job scheduler.
export const DRIVE_ALERT_JOBS = { send: 'drive-alert' } as const;
export const DRIVE_ALERT_INTERVAL_MS = 60_000;
