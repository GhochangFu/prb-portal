// The documents sweep (R1-17 lead decision L6): each minute it adds the job `application-pdf` for
// each submitted application with no application PDF, and the job `confirmation` for each complete
// application with fewer than 2 confirmation rows. The submit adds the first job
// too (R1-155); the sweep is the safety net for it, and the only trigger of `confirmation`.
// It reads the table document_todo (item gate R2): a trigger on application adds a row when the
// application is submitted or complete, and a trigger deletes it in the transaction of the insert
// of the job. So the cost of a run follows the backlog, not the count of the applications of a
// drive.
// The job IDs come from the data, so a second run adds no second job. A drive that fails and an
// add that fails do not stop the run (the form of runPrintSweep of @prb/files/jobs).
// A job that keeps failing never writes its row, so its application stays in the todo list. A
// keyset cursor per drive and per job name (gate finding F1) lets the sweep move past such
// applications: a run that reads `limit` IDs keeps the last one, and the next run reads the IDs
// after it; a run that reads fewer than `limit` IDs starts the next run from the oldest again.
// R1-22 (item plan P18, P19): an edit adds the todo rows 'application_pdf' and 'edit_notice'. The
// PDF job of an edit gets the edit number in its data (its own job ID), and a third adder adds the
// job `edit-notice` with the edit number. The result and the run line keep their 2 counts of R1-17;
// the edit-notice job writes its own lines.
import { errorFields, openAuditDatabases, type AuditLogger } from '@prb/audit';
import type { DocumentJobData } from './queue.js';
import { readConfirmationTodo, readEditNoticeTodo, readPdfTodo } from './rows.js';

/** The most applications of 1 drive and 1 job name in 1 run. */
export const DOCUMENTS_SWEEP_LIMIT = 500;

/**
 * The cursors of the sweep: the key `<driveCode>:<pdf|confirmation|edit_notice>`, the value the
 * last ID that a full run read. In the memory of the worker process: a new process starts from the
 * oldest.
 */
export type SweepCursors = Map<string, string>;

const CURSORS: SweepCursors = new Map();

/** Reads 1 page after the cursor of `key` and moves the cursor (see the head of the file). */
async function readPage<T extends { id: string }>(
  cursors: SweepCursors,
  key: string,
  limit: number,
  read: (afterId: string) => Promise<T[]>,
): Promise<T[]> {
  const items = await read(cursors.get(key) ?? '0');
  const last = items.at(-1);
  if (items.length >= limit && last !== undefined) cursors.set(key, last.id);
  else cursors.delete(key);
  return items;
}

/** The job data of a todo item: the edit number only when it is above 0. */
function dataOf(driveCode: string, item: { id: string; editNo: number }): DocumentJobData {
  return item.editNo > 0
    ? { driveCode, applicationId: item.id, editNo: item.editNo }
    : { driveCode, applicationId: item.id };
}

/** Each `add` gives true when it added, retried or replaced a job, false when the queue has the job. */
export async function runDocumentsSweep(
  deps: {
    centralDatabaseUrl: string;
    logger: AuditLogger;
    confirmations: boolean;
    /** Default DOCUMENTS_SWEEP_LIMIT. */
    limit?: number;
    /** Default the cursors of the process. */
    cursors?: SweepCursors;
  },
  add: {
    pdf: (data: DocumentJobData) => Promise<boolean>;
    confirmation: (data: DocumentJobData) => Promise<boolean>;
    /** R1-22: the job `edit-notice` (data with editNo). */
    editNotice: (data: DocumentJobData) => Promise<boolean>;
  },
): Promise<{ pdfQueued: number; confirmationQueued: number }> {
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  const limit = deps.limit ?? DOCUMENTS_SWEEP_LIMIT;
  const cursors = deps.cursors ?? CURSORS;
  let pdfQueued = 0;
  let confirmationQueued = 0;
  // An error of the queue for 1 application: that job is not queued, the run goes on, and the
  // next run tries it again. The line has no value and no message.
  const addEach = async (
    items: readonly DocumentJobData[],
    addOne: (data: DocumentJobData) => Promise<boolean>,
  ): Promise<number> => {
    let queued = 0;
    for (const data of items) {
      const { driveCode, applicationId } = data;
      try {
        if (await addOne(data)) queued += 1;
      } catch (error) {
        deps.logger.error(
          { event: 'documents_sweep_add_failed', driveCode, applicationId, ...errorFields(error) },
          'documents sweep add failed',
        );
      }
    }
    return queued;
  };
  const driveFailed = (driveCode: string, error: unknown): void => {
    deps.logger.error(
      { event: 'documents_sweep_drive_failed', driveCode, ...errorFields(error) },
      'documents sweep drive failed',
    );
  };
  try {
    for (const ref of await databases.list()) {
      const driveCode = ref.driveCode;
      if (driveCode === null || ref.state !== 'ready') continue;
      // Each kind reads its page and adds its jobs before the next kind reads (item gate run 3,
      // G3): a read that fails moves no cursor of a page that was not added. addEach never throws.
      // A drive that fails does not stop the others; the next run tries again.
      let db: ReturnType<typeof databases.open>;
      let pdfTodo: { id: string; editNo: number }[];
      try {
        db = databases.open(ref);
        pdfTodo = await readPage(cursors, `${driveCode}:pdf`, limit, (afterId) =>
          readPdfTodo(db, limit, afterId),
        );
      } catch (error) {
        driveFailed(driveCode, error);
        continue;
      }
      pdfQueued += await addEach(
        pdfTodo.map((item) => dataOf(driveCode, item)),
        add.pdf,
      );
      if (!deps.confirmations) continue;
      let confirmationTodo: { id: string }[];
      try {
        confirmationTodo = await readPage(cursors, `${driveCode}:confirmation`, limit, (afterId) =>
          readConfirmationTodo(db, limit, afterId).then((ids) => ids.map((id) => ({ id }))),
        );
      } catch (error) {
        driveFailed(driveCode, error);
        continue;
      }
      confirmationQueued += await addEach(
        confirmationTodo.map((item) => ({ driveCode, applicationId: item.id })),
        add.confirmation,
      );
      let editNoticeTodo: { id: string; editNo: number }[];
      try {
        editNoticeTodo = await readPage(cursors, `${driveCode}:edit_notice`, limit, (afterId) =>
          readEditNoticeTodo(db, limit, afterId),
        );
      } catch (error) {
        driveFailed(driveCode, error);
        continue;
      }
      await addEach(
        editNoticeTodo.map((item) => dataOf(driveCode, item)),
        add.editNotice,
      );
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
