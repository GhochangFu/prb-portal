// The sweep of the print copies (R1-15, design 15): each minute it adds a job for each checked
// photo or signature with no print copy, so a business event does not depend on Redis. BullMQ
// does not add a job with an ID that the queue has, so a second run adds no second job.
import { errorFields, openAuditDatabases, type AuditLogger } from '@prb/audit';
import { readPrintTodo } from './rows.js';

/** The most rows of 1 drive in 1 run. */
export const SWEEP_LIMIT = 500;

/** Adds a job for each checked photo or signature row with print_state none of each ready drive. */
export async function runPrintSweep(
  deps: { centralDatabaseUrl: string; logger: AuditLogger },
  add: (data: { driveCode: string; fileId: string }) => Promise<void>,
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
      // An error of the queue stops the run: the next run tries again.
      for (const fileId of todo) {
        await add({ driveCode: ref.driveCode, fileId });
        queued += 1;
      }
    }
  } finally {
    await databases.close().catch(() => undefined);
  }
  deps.logger.info({ event: 'print_sweep_run', queued }, 'print sweep run');
  return { queued };
}
