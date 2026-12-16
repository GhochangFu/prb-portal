// R1-68: the job of the worker (the pattern of @prb/duplicates): it opens the central pool and 1
// pool for each ready drive database (openAuditDatabases; 1 pool for each database name for the
// time of the job), runs batches of the re-check step until a batch finds no work row (at most
// HOLD_CHECK_MAX_BATCHES), and closes the pools, also on an error. A work row that failed (or that
// another run had) is not taken again in the same job run.
import { openAuditDatabases, type AuditLogger } from '@prb/audit';
import type { Kysely } from 'kysely';
import { runHoldCheck, type HoldCheckRun, type HoldDrive } from './check.js';

export const HOLD_CHECK_MAX_BATCHES = 50;

export interface HoldJobDeps {
  centralDatabaseUrl: string;
  logger: AuditLogger;
  now?: () => Date;
}

export async function runHoldCheckJob(deps: HoldJobDeps): Promise<HoldCheckRun> {
  const databases = openAuditDatabases(deps.centralDatabaseUrl);
  const pools = new Map<string, Kysely<unknown>>();
  // The drives with the state ready, in "C" order of the code (the order of list()).
  const drives = async (): Promise<HoldDrive[]> => {
    const refs = await databases.list();
    const ready: HoldDrive[] = [];
    for (const ref of refs) {
      if (ref.driveCode === null || ref.state !== 'ready') continue;
      let db = pools.get(ref.database);
      if (db === undefined) {
        db = databases.open(ref);
        pools.set(ref.database, db);
      }
      ready.push({ driveCode: ref.driveCode, db });
    }
    return ready;
  };
  const sums: HoldCheckRun = { processed: 0, skipped: 0, failed: 0, held: 0, lifted: 0, moved: 0 };
  const passed = new Set<string>();
  try {
    for (let batch = 0; batch < HOLD_CHECK_MAX_BATCHES; batch += 1) {
      const run = await runHoldCheck(
        {
          central: databases.central,
          drives,
          logger: deps.logger,
          ...(deps.now === undefined ? {} : { now: deps.now }),
        },
        passed,
      );
      sums.processed += run.processed;
      sums.skipped += run.skipped;
      sums.failed += run.failed;
      sums.held += run.held;
      sums.lifted += run.lifted;
      sums.moved += run.moved;
      if (run.processed + run.failed + run.skipped === 0) break;
    }
    return sums;
  } finally {
    await databases.close();
  }
}
