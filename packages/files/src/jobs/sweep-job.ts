// The sweep of the print copies (R1-15, design 15): each minute it adds a job for each checked
// photo or signature with no print copy, so a business event does not depend on Redis. BullMQ
// does not add a job with an ID that the queue has, so a second run adds no second job. The add
// retries a job of the row that is in the failed set (it failed before it could mark the row). An
// add that fails does not stop the run (owner fix 2f).
import { errorFields, openAuditDatabases, type AuditLogger } from '@prb/audit';
import { readPrintTodo } from './rows.js';

/** The most rows of 1 drive in 1 run. */
export const SWEEP_LIMIT = 500;

/**
 * Adds a job for each checked photo or signature row with print_state none of each ready drive.
 * `add` gives true when it added or retried a job, false when the queue has the job already.
 * `queued` counts only the true ones; an add that throws counts as not queued.
 */
export async function runPrintSweep(
  deps: { centralDatabaseUrl: string; logger: AuditLogger },
  add: (data: { driveCode: string; fileId: string }) => Promise<boolean>,
): Promise<{ queued: number }> {
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  let queued = 0;
  try {
    for (const ref of await databases.list()) {
      if (ref.driveCode === null || ref.state !== 'ready') continue;
      let todo: string[];
      try {
        todo = await readPrintTodo(databases.open(ref), SWEEP_LIMIT);
      } catch (error) {
        // A drive that fails does not stop the others; the next run tries again.
        deps.logger.error(
          { event: 'print_sweep_drive_failed', driveCode: ref.driveCode, ...errorFields(error) },
          'print sweep drive failed',
        );
        continue;
      }
      // An error of the queue for 1 row: that row is not queued, the run goes on with the other
      // rows and drives, and the next run tries it again. The line has no key and no message.
      for (const fileId of todo) {
        try {
          if (await add({ driveCode: ref.driveCode, fileId })) queued += 1;
        } catch (error) {
          deps.logger.error(
            {
              event: 'print_sweep_add_failed',
              driveCode: ref.driveCode,
              fileId,
              ...errorFields(error),
            },
            'print sweep add failed',
          );
        }
      }
    }
  } finally {
    await databases.close().catch(() => undefined);
  }
  deps.logger.info({ event: 'print_sweep_run', queued }, 'print sweep run');
  return { queued };
}
