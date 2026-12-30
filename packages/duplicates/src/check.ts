// The check step of the duplicate check (R1-08): the worker processes the work items that the
// trigger duplicate_check_enqueue wrote at a save of a new father's name or mother's name. 1 work item is 1
// withAudit transaction (read committed): lock the work row, compare the account with the other
// accounts of the same date of birth, write the new entries, mark the work row. An error rolls
// back all of it and writes 1 log line; the next run tries the item again.
import { randomUUID } from 'node:crypto';
import { ACCOUNT_OBJECT_TYPE } from '@prb/accounts';
import {
  addAuditEvent,
  errorFields,
  withAudit,
  type AuditContext,
  type AuditLogger,
} from '@prb/audit';
import type { Kysely } from 'kysely';
import { matchIdentity } from './match/match.js';
import { findCandidates } from './search.js';
import {
  DUPLICATE_ENTRY_OBJECT_TYPE,
  claimWork,
  insertEntries,
  markWorkProcessed,
  pairOf,
  pendingWork,
  reopenEntries,
} from './store.js';
import type { NewEntry, WorkItem } from './store.js';

export const DUPLICATE_CHECK_ACTOR = 'duplicate-check';
export const DUPLICATE_CHECK_ACTION = 'duplicate.check';
export const DUPLICATE_REOPEN_ACTION = 'duplicate.reopen';
export const DUPLICATE_CHECK_BATCH = 100;

export interface DuplicateCheckDeps {
  db: Kysely<unknown>; // prb_central as prb_app
  logger: AuditLogger;
  now?: () => Date; // default: the real time
  batchSize?: number; // default DUPLICATE_CHECK_BATCH
}

export interface DuplicateCheckRun {
  processed: number; // the work items that this run marked
  skipped: number; // the work items that another run had
  failed: number;
  entries: number; // the entries that are new or open again
}

export type WorkResult = 'processed' | 'skipped' | 'failed';

// Another transaction has the work row, or it is processed: this run does nothing with it.
class Skipped extends Error {
  constructor() {
    super('duplicate_work_skipped');
    this.name = 'Skipped';
  }
}

// The entries of the account: 1 for each other account that matches.
async function matchesOf(db: Kysely<unknown>, accountId: string): Promise<NewEntry[]> {
  const { subject, candidates } = await findCandidates(db, accountId);
  if (subject?.fatherName == null || subject.motherName === null) return [];
  const rows: NewEntry[] = [];
  for (const candidate of candidates) {
    const result = matchIdentity(subject, candidate);
    if (!('score' in result) || !result.match) continue;
    rows.push({
      id: randomUUID(),
      ...pairOf(subject.id, candidate.id),
      score: result.score,
      fields: result.fields,
    });
  }
  return rows;
}

// 1 work item in 1 withAudit transaction (P5). It never throws.
export async function checkWorkItem(
  deps: DuplicateCheckDeps,
  work: WorkItem,
): Promise<{ result: WorkResult; entries: number }> {
  const now = deps.now?.() ?? new Date();
  const context: AuditContext = {
    actorId: DUPLICATE_CHECK_ACTOR,
    actorRole: 'system',
    action: DUPLICATE_CHECK_ACTION,
    objectType: ACCOUNT_OBJECT_TYPE,
    objectId: work.accountId,
    ip: null,
  };
  try {
    const entries = await withAudit(
      deps.db,
      context,
      async (trx) => {
        if (!(await claimWork(trx, work.id))) throw new Skipped();
        const rows = await matchesOf(trx, work.accountId);
        const added = await insertEntries(trx, { rows, now });
        const reopened = await reopenEntries(trx, { rows, now });
        for (const id of reopened) {
          await addAuditEvent(trx, {
            ...context,
            action: DUPLICATE_REOPEN_ACTION,
            objectType: DUPLICATE_ENTRY_OBJECT_TYPE,
            objectId: id,
            oldValue: { status: 'not_duplicate' },
            newValue: { status: 'open' },
          });
        }
        await markWorkProcessed(trx, work.id, now);
        return added + reopened.length;
      },
      { isolationLevel: 'read committed', newValue: (count) => ({ entries: count }) },
    );
    return { result: 'processed', entries };
  } catch (error) {
    if (error instanceof Skipped) return { result: 'skipped', entries: 0 };
    deps.logger.error(
      {
        event: 'duplicate_check_failed',
        accountId: work.accountId,
        workId: work.id,
        ...errorFields(error),
      },
      'duplicate check failed',
    );
    return { result: 'failed', entries: 0 };
  }
}

// 1 batch: the pending work items, in the order of id, each in its own transaction. `passed`
// holds the IDs of the items that failed or that another run had in this job run: the batch does
// not take them again, and it adds its own such items to the set. So items that fail each time do
// not block the newer items; the next job run (a new set) tries them again.
export async function runDuplicateCheck(
  deps: DuplicateCheckDeps,
  passed: Set<string> = new Set(),
): Promise<DuplicateCheckRun> {
  const work = await pendingWork(deps.db, deps.batchSize ?? DUPLICATE_CHECK_BATCH, [...passed]);
  const run: DuplicateCheckRun = { processed: 0, skipped: 0, failed: 0, entries: 0 };
  for (const item of work) {
    const { result, entries } = await checkWorkItem(deps, item);
    run[result] += 1;
    run.entries += entries;
    if (result !== 'processed') passed.add(item.id);
  }
  if (run.processed + run.failed > 0) {
    deps.logger.info({ event: 'duplicate_check_run', ...run }, 'duplicate check run');
  }
  return run;
}
