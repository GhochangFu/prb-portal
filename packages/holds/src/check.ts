// R1-68: the re-check step of the hold rule after a link and an unlink (planner decision D7). The
// trigger hold_check_enqueue of the link table writes 1 work row for each of the 2 accounts. 1 work
// row is 1 central withAudit transaction (read committed): claim the row, read the group (the
// account and its linked accounts), run the rule in each ready drive (1 drive transaction for each
// drive, withAuditContext with the actor system), mark the row. An error of a drive rolls back the
// central transaction: the row stays, and a second central transaction records the failed attempt
// (lead review N2: a backoff, and after the last attempt the row is set aside). The rule is
// idempotent, so the drives that passed before the error are safe.
//
// The log lines: application_held, application_hold_lifted, application_hold_changed (after the
// commit of a drive: driveCode, holdId, trigger), hold_check_failed (driveCode, or null for an
// error of the central database; workId; the name and the code of the error), hold_check_set_aside
// (in place of hold_check_failed at the last attempt: workId, attempts, the name and the code of
// the error) and hold_check_run
// (the counts). No line has an account ID or a value of a candidate.
import { ACCOUNT_OBJECT_TYPE } from '@prb/accounts';
import {
  errorFields,
  withAudit,
  withAuditContext,
  type AuditActorContext,
  type AuditContext,
  type AuditLogger,
} from '@prb/audit';
import { linkedAccountsOf } from '@prb/duplicates';
import type { Kysely } from 'kysely';
import { applyHoldRule, type HoldChange, type HoldRuleResult } from './rule.js';
import { lockAccounts, lockRule } from './store.js';
import {
  claimHoldWork,
  markHoldWorkProcessed,
  pendingHoldWork,
  recordHoldWorkFailure,
  type HoldWorkItem,
} from './work.js';

export const HOLD_CHECK_ACTOR = 'hold-check';
export const HOLD_CHECK_ACTION = 'hold.check';
export const HOLD_CHECK_BATCH = 100;

export interface HoldDrive {
  driveCode: string;
  db: Kysely<unknown>; // the drive database as prb_app
}

export interface HoldCheckDeps {
  central: Kysely<unknown>; // prb_central as prb_app
  drives: () => Promise<HoldDrive[]>; // the ready drives, in "C" order of the code
  logger: AuditLogger;
  now?: () => Date; // default: the real time
  batchSize?: number; // default HOLD_CHECK_BATCH
}

export interface HoldCheckRun {
  processed: number; // the work rows that this run marked
  skipped: number; // the work rows that another run had
  failed: number;
  held: number;
  lifted: number;
  moved: number;
}

type ItemResult = 'processed' | 'skipped' | 'failed';

interface Sums {
  drives: number;
  held: number;
  lifted: number;
  moved: number;
}

const SYSTEM: AuditActorContext = { actorId: null, actorRole: 'system', ip: null };

// Another transaction has the work row, or it is processed: this run does nothing with it.
class Skipped extends Error {
  constructor() {
    super('hold_work_skipped');
    this.name = 'Skipped';
  }
}

// An error of the rule in 1 drive. The message holds no value.
class DriveFailed extends Error {
  constructor(
    readonly driveCode: string,
    readonly error: unknown,
  ) {
    super('hold_drive_failed');
    this.name = 'DriveFailed';
  }
}

function logChanges(logger: AuditLogger, driveCode: string, result: HoldRuleResult): void {
  const lines: [string, readonly HoldChange[]][] = [
    ['application_held', result.held],
    ['application_hold_lifted', result.lifted],
    ['application_hold_changed', result.moved],
  ];
  for (const [event, changes] of lines) {
    for (const change of changes) {
      logger.info(
        { event, driveCode, holdId: change.holdId, trigger: change.trigger },
        event.replaceAll('_', ' '),
      );
    }
  }
}

// The rule for the group in 1 drive: the account keys, the rule key, then applyHoldRule.
function checkDrive(
  drive: HoldDrive,
  group: readonly string[],
  now: Date,
): Promise<HoldRuleResult> {
  return withAuditContext(
    drive.db,
    SYSTEM,
    async (trx) => {
      await lockAccounts(trx, group);
      await lockRule(trx);
      return applyHoldRule(trx, { accountIds: group, trigger: 'link', now, requestId: null });
    },
    { isolationLevel: 'read committed' },
  );
}

// The audit context of the transactions of 1 work row.
function contextOf(work: HoldWorkItem): AuditContext {
  return {
    actorId: HOLD_CHECK_ACTOR,
    actorRole: 'system',
    action: HOLD_CHECK_ACTION,
    objectType: ACCOUNT_OBJECT_TYPE,
    objectId: work.accountId,
    ip: null,
  };
}

function logSetAside(
  deps: HoldCheckDeps,
  work: HoldWorkItem,
  attempts: number,
  cause: Record<string, unknown>,
): void {
  deps.logger.error(
    { event: 'hold_check_set_aside', workId: work.id, attempts, ...cause },
    'hold check set aside',
  );
}

// 1 work row in 1 central withAudit transaction. `markOnly`: the group of the account passed in
// this batch, so the row is only marked. It never throws. `group` is the group that the item read
// (the account alone when the item failed before the read).
async function checkItem(
  deps: HoldCheckDeps,
  work: HoldWorkItem,
  markOnly: boolean,
): Promise<{ result: ItemResult; group: string[]; sums: Sums }> {
  const now = deps.now?.() ?? new Date();
  const context = contextOf(work);
  const sums: Sums = { drives: 0, held: 0, lifted: 0, moved: 0 };
  let group: string[] = [work.accountId];
  try {
    await withAudit(
      deps.central,
      context,
      async (trx) => {
        if (!(await claimHoldWork(trx, work.id))) throw new Skipped();
        if (!markOnly) {
          group = [work.accountId, ...(await linkedAccountsOf(trx, work.accountId))];
          const drives = await deps.drives();
          for (const drive of drives) {
            let result: HoldRuleResult;
            try {
              result = await checkDrive(drive, group, now);
            } catch (error) {
              throw new DriveFailed(drive.driveCode, error);
            }
            logChanges(deps.logger, drive.driveCode, result);
            sums.held += result.held.length;
            sums.lifted += result.lifted.length;
            sums.moved += result.moved.length;
          }
          sums.drives = drives.length;
        }
        await markHoldWorkProcessed(trx, work.id, now);
      },
      { isolationLevel: 'read committed', newValue: () => ({ ...sums }) },
    );
    return { result: 'processed', group, sums };
  } catch (error) {
    const none: Sums = { drives: 0, held: 0, lifted: 0, moved: 0 };
    if (error instanceof Skipped) return { result: 'skipped', group, sums: none };
    const failed = error instanceof DriveFailed ? error : null;
    const cause = errorFields(failed?.error ?? error);
    const attempt = await recordFailure(deps, context, work, now);
    if (attempt?.setAside === true) {
      logSetAside(deps, work, attempt.attempts, cause);
    } else {
      deps.logger.error(
        {
          event: 'hold_check_failed',
          driveCode: failed?.driveCode ?? null,
          workId: work.id,
          ...cause,
        },
        'hold check failed',
      );
    }
    return { result: 'failed', group, sums: none };
  }
}

// The failed attempt of a work row, in its own central withAudit transaction. null when the row
// is gone, or when this write fails too (the row then stays as it is, and the next run takes it).
async function recordFailure(
  deps: HoldCheckDeps,
  context: AuditContext,
  work: HoldWorkItem,
  now: Date,
): Promise<{ attempts: number; setAside: boolean } | null> {
  try {
    return await withAudit(
      deps.central,
      context,
      (trx) => recordHoldWorkFailure(trx, work.id, now),
      { isolationLevel: 'read committed', newValue: (result) => ({ ...result }) },
    );
  } catch {
    return null;
  }
}

// 1 batch: the pending work rows, in the order of id. `passed` holds the IDs of the rows that
// failed or that another run had in this job run: the batch does not take them again, and it adds
// its own such rows to the set. In 1 batch a work row of an account whose group passed is only
// marked, and a work row of an account whose group failed is counted as failed with no second log
// line.
export async function runHoldCheck(
  deps: HoldCheckDeps,
  passed: Set<string> = new Set(),
): Promise<HoldCheckRun> {
  const now = deps.now?.() ?? new Date();
  const work = await pendingHoldWork(
    deps.central,
    deps.batchSize ?? HOLD_CHECK_BATCH,
    [...passed],
    now,
  );
  const run: HoldCheckRun = { processed: 0, skipped: 0, failed: 0, held: 0, lifted: 0, moved: 0 };
  const done = new Set<string>();
  const broken = new Set<string>();
  for (const item of work) {
    if (broken.has(item.accountId)) {
      // The group of the account failed in this batch: the row counts 1 failed attempt too, with
      // no second hold_check_failed line (lead review N2).
      const attempt = await recordFailure(deps, contextOf(item), item, now);
      if (attempt?.setAside === true) {
        logSetAside(deps, item, attempt.attempts, { errorName: 'GroupFailed' });
      }
      run.failed += 1;
      passed.add(item.id);
      continue;
    }
    const { result, group, sums } = await checkItem(deps, item, done.has(item.accountId));
    run[result] += 1;
    run.held += sums.held;
    run.lifted += sums.lifted;
    run.moved += sums.moved;
    if (result === 'processed') {
      for (const account of group) done.add(account);
    } else {
      passed.add(item.id);
      if (result === 'failed') for (const account of group) broken.add(account);
    }
  }
  if (run.processed + run.failed > 0) {
    deps.logger.info({ event: 'hold_check_run', ...run }, 'hold check run');
  }
  return run;
}
