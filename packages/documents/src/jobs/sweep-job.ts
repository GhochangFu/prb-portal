// The documents sweep (R1-17 lead decision L6): each minute it adds the job `application-pdf` for
// each submitted application with no application PDF, and the job `confirmation` for each complete
// application with fewer than 2 confirmation rows. The sweep is the only trigger of the 2 jobs.
// The job IDs come from the data, so a second run adds no second job. A drive that fails and an
// add that fails do not stop the run (the form of runPrintSweep of @prb/files/jobs).
import { errorFields, openAuditDatabases, type AuditLogger } from '@prb/audit';
import type { DocumentJobData } from './queue.js';
import { readConfirmationTodo, readPdfTodo } from './rows.js';

/** The most applications of 1 drive and 1 job name in 1 run. */
export const DOCUMENTS_SWEEP_LIMIT = 500;

/** Each `add` gives true when it added, retried or replaced a job, false when the queue has the job. */
export async function runDocumentsSweep(
  deps: { centralDatabaseUrl: string; logger: AuditLogger; confirmations: boolean },
  add: {
    pdf: (data: DocumentJobData) => Promise<boolean>;
    confirmation: (data: DocumentJobData) => Promise<boolean>;
  },
): Promise<{ pdfQueued: number; confirmationQueued: number }> {
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let pdfQueued = 0;
  let confirmationQueued = 0;
  // An error of the queue for 1 application: that job is not queued, the run goes on, and the
  // next run tries it again. The line has no value and no message.
  const addEach = async (
    driveCode: string,
    ids: readonly string[],
    addOne: (data: DocumentJobData) => Promise<boolean>,
  ): Promise<number> => {
    let queued = 0;
    for (const applicationId of ids) {
      try {
        if (await addOne({ driveCode, applicationId })) queued += 1;
      } catch (error) {
        deps.logger.error(
          { event: 'documents_sweep_add_failed', driveCode, applicationId, ...errorFields(error) },
          'documents sweep add failed',
        );
      }
    }
    return queued;
  };
  try {
    for (const ref of await databases.list()) {
      const driveCode = ref.driveCode;
      if (driveCode === null || ref.state !== 'ready') continue;
      let pdfTodo: string[];
      let confirmationTodo: string[];
      try {
        const db = databases.open(ref);
        pdfTodo = await readPdfTodo(db, DOCUMENTS_SWEEP_LIMIT);
        confirmationTodo = deps.confirmations
          ? await readConfirmationTodo(db, DOCUMENTS_SWEEP_LIMIT)
          : [];
      } catch (error) {
        // A drive that fails does not stop the others; the next run tries again.
        deps.logger.error(
          { event: 'documents_sweep_drive_failed', driveCode, ...errorFields(error) },
          'documents sweep drive failed',
        );
        continue;
      }
      pdfQueued += await addEach(driveCode, pdfTodo, add.pdf);
      confirmationQueued += await addEach(driveCode, confirmationTodo, add.confirmation);
    }
  } finally {
    await databases.close().catch(() => undefined);
  }
  deps.logger.info(
    { event: 'documents_sweep_run', pdfQueued, confirmationQueued },
    'documents sweep run',
  );
  return { pdfQueued, confirmationQueued };
}
