// R1-68: the rule "the first complete application stays valid" in a drive database (design §7;
// planner decisions D3 to D6). applyHoldRule reads the members, makes the plan (holdPlanOf) and
// applies it; each change writes 1 audit event with the actor system. holdCheckOfAccount is the
// call of the transaction that made an application complete. decideHold is the decision of a PRB
// admin. The log lines are the task of the caller: this module logs nothing.
import { randomUUID } from 'node:crypto';
import { addAuditEvent } from '@prb/audit';
import { linkedAccountsOf } from '@prb/duplicates';
import type { Transaction } from 'kysely';
import { holdPlanOf } from './plan.js';
import {
  HOLD_OBJECT_TYPE,
  decideHoldRow,
  insertHold,
  liftHold,
  lockAccounts,
  lockRule,
  moveHold,
  readMembers,
  setDecidedState,
  type HoldTrigger,
  type MemberRow,
} from './store.js';

export interface HoldChange {
  holdId: string;
  applicationId: string;
  trigger: HoldTrigger; // the trigger of the hold row
}

export interface HoldRuleResult {
  held: HoldChange[];
  lifted: HoldChange[];
  moved: HoldChange[];
}

// The result of a rule call that changed nothing.
export const NO_HOLD_CHANGE: HoldRuleResult = Object.freeze({
  held: Object.freeze([]) as unknown as HoldChange[],
  lifted: Object.freeze([]) as unknown as HoldChange[],
  moved: Object.freeze([]) as unknown as HoldChange[],
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// An audit event of the rule: actor system, no IP, the request of the caller.
function systemEvent(
  requestId: string | null,
  event: {
    action: string;
    objectType: string;
    objectId: string;
    oldValue: unknown;
    newValue: unknown;
  },
) {
  return { actorId: null, actorRole: 'system' as const, ip: null, requestId, ...event };
}

function memberOf(members: ReadonlyMap<string, MemberRow>, id: string): MemberRow {
  const member = members.get(id);
  if (member === undefined) throw new Error('hold_state_invalid');
  return member;
}

// Call it in a transaction that has the account keys of `accountIds` and the rule key. Reads the
// members, makes the plan and applies it: first the lifts, then the moves, then the holds. Each
// change writes 1 audit event (addAuditEvent). No change: no row and no event (NO_HOLD_CHANGE).
export async function applyHoldRule<DB>(
  trx: Transaction<DB>,
  input: {
    accountIds: readonly string[];
    trigger: HoldTrigger;
    now: Date;
    requestId: string | null;
  },
): Promise<HoldRuleResult> {
  const rows = await readMembers(trx, input.accountIds);
  const plan = holdPlanOf(rows);
  if (plan.hold.length + plan.lift.length + plan.move.length === 0) return NO_HOLD_CHANGE;
  const members = new Map(rows.map((row) => [row.id, row]));
  const result: HoldRuleResult = { held: [], lifted: [], moved: [] };

  for (const id of plan.lift) {
    const member = memberOf(members, id);
    const holdId = member.openHoldId ?? '';
    await liftHold(trx, { holdId, applicationId: id, now: input.now });
    await addAuditEvent(
      trx,
      systemEvent(input.requestId, {
        action: 'application.hold_lifted',
        objectType: HOLD_OBJECT_TYPE,
        objectId: holdId,
        oldValue: { status: 'open', state: 'held' },
        newValue: { status: 'lifted', state: 'submitted' },
      }),
    );
    result.lifted.push({ holdId, applicationId: id, trigger: member.openHoldTrigger ?? 'submit' });
  }

  for (const move of plan.move) {
    const member = memberOf(members, move.id);
    const holdId = member.openHoldId ?? '';
    await moveHold(trx, { holdId, validApplicationId: move.validId });
    await addAuditEvent(
      trx,
      systemEvent(input.requestId, {
        action: 'application.hold_changed',
        objectType: HOLD_OBJECT_TYPE,
        objectId: holdId,
        oldValue: { validApplicationNo: member.openHoldValidNo },
        newValue: { validApplicationNo: memberOf(members, move.validId).applicationNo },
      }),
    );
    result.moved.push({
      holdId,
      applicationId: move.id,
      trigger: member.openHoldTrigger ?? 'submit',
    });
  }

  for (const hold of plan.hold) {
    const holdId = randomUUID();
    await insertHold(trx, {
      id: holdId,
      applicationId: hold.id,
      validApplicationId: hold.validId,
      trigger: input.trigger,
      now: input.now,
    });
    await addAuditEvent(
      trx,
      systemEvent(input.requestId, {
        action: 'application.held',
        objectType: 'application',
        objectId: hold.id,
        oldValue: { state: 'submitted' },
        newValue: {
          state: 'held',
          holdId,
          validApplicationNo: memberOf(members, hold.validId).applicationNo,
          trigger: input.trigger,
        },
      }),
    );
    result.held.push({ holdId, applicationId: hold.id, trigger: input.trigger });
  }
  return result;
}

// Lead review N1: the keys of the rule before the submit takes its time. The account key, then
// (with a linked account) the rule key. The keys are held until the commit, so a linked submit
// that waits here takes its time (and its application id) after the commit of the one before it:
// "first" (the earliest submitted_at, then the lower id) follows the commit order. An account
// with no linked account takes only its own key.
export async function lockHoldRuleOfAccount<DB>(
  trx: Transaction<DB>,
  input: { central: Parameters<typeof linkedAccountsOf>[0]; accountId: string },
): Promise<void> {
  await lockAccounts(trx, [input.accountId]);
  const linked = await linkedAccountsOf(input.central, input.accountId);
  if (linked.length > 0) await lockRule(trx);
}

// For the transaction that made an application complete (the submit of R1-16; later the paid
// result of R1-18). The account key first, then the links (D4): an account with no linked account
// gives NO_HOLD_CHANGE with no other statement, and never waits for another account. Else the
// rule key and the rule with the account and its linked accounts. An error of the central read
// goes to the caller.
export async function holdCheckOfAccount<DB>(
  trx: Transaction<DB>,
  input: {
    central: Parameters<typeof linkedAccountsOf>[0];
    accountId: string;
    trigger: HoldTrigger;
    now: Date;
    requestId: string | null;
  },
): Promise<HoldRuleResult> {
  await lockAccounts(trx, [input.accountId]);
  const linked = await linkedAccountsOf(input.central, input.accountId);
  if (linked.length === 0) return NO_HOLD_CHANGE;
  await lockRule(trx);
  return applyHoldRule(trx, {
    accountIds: [input.accountId, ...linked],
    trigger: input.trigger,
    now: input.now,
    requestId: input.requestId,
  });
}

// The decision of a PRB admin (A3). The rule key first: a decision waits for a running rule, and
// a second decision of the same hold sees the first. 'not_found': no hold with the ID (also a text
// that is not a UUID). 'already_decided': the status is not open. Else the hold gets released or
// cancelled with the 3 decision columns, and application.state changes from 'held' to
// 'submitted' (release) or 'cancelled' (cancel). The caller writes the audit event. Throws
// Error('hold_state_invalid') when the application row did not change.
export async function decideHold<DB>(
  trx: Transaction<DB>,
  input: {
    holdId: string;
    decision: 'release' | 'cancel';
    decidedBy: string;
    reason: string;
    now: Date;
  },
): Promise<
  { applicationId: string; state: 'submitted' | 'cancelled' } | 'not_found' | 'already_decided'
> {
  await lockRule(trx);
  if (!UUID_PATTERN.test(input.holdId)) return 'not_found';
  const release = input.decision === 'release';
  const row = await decideHoldRow(trx, {
    holdId: input.holdId,
    status: release ? 'released' : 'cancelled',
    decidedBy: input.decidedBy,
    reason: input.reason,
    now: input.now,
  });
  if (typeof row === 'string') return row;
  const state = release ? 'submitted' : 'cancelled';
  await setDecidedState(trx, { applicationId: row.applicationId, state });
  return { applicationId: row.applicationId, state };
}
