// The job of the worker (R1-08): it opens its own pool of prb_app, runs batches of the check step
// until a batch processes no work item (at most DUPLICATE_CHECK_MAX_BATCHES), and closes the pool,
// also on an error.
import { openDatabase, parseConnectionUrl, type AuditLogger } from '@prb/audit';
import { runDuplicateCheck, type DuplicateCheckRun } from './check.js';

export const DUPLICATE_CHECK_MAX_BATCHES = 50;
const POOL_MAX = 2;

export interface DuplicateJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  now?: () => Date;
}

export async function runDuplicateCheckJob(deps: DuplicateJobDeps): Promise<DuplicateCheckRun> {
  const db = openDatabase<unknown>(parseConnectionUrl(deps.centralDatabaseUrl), POOL_MAX);
  const sums: DuplicateCheckRun = { processed: 0, skipped: 0, failed: 0, entries: 0 };
  try {
    for (let batch = 0; batch < DUPLICATE_CHECK_MAX_BATCHES; batch += 1) {
      const run = await runDuplicateCheck({
        db,
        logger: deps.logger,
        ...(deps.now === undefined ? {} : { now: deps.now }),
      });
      sums.processed += run.processed;
      sums.skipped += run.skipped;
      sums.failed += run.failed;
      sums.entries += run.entries;
      if (run.processed === 0) break;
    }
    return sums;
  } finally {
    await db.destroy();
  }
}
