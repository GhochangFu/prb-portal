// R1-68: the pure rule "the first complete application stays valid" (design §7; assumptions A1
// to A5 of the test-case file). No database, no clock: the caller reads the members and applies
// the plan.
import { isApplicationComplete } from '@prb/application/form';

// 1 submitted application of the link group in 1 drive.
export interface HoldMember {
  id: string; // application.id (a bigint text)
  state: string | null;
  paymentState: string | null;
  submittedAt: Date;
  released: boolean; // the application has a hold with the status released
  openHoldValidId: string | null; // valid_application_id of its open hold, or null
}

// validId: the first complete application (null with no member). hold: the applications to
// hold, with the valid application. lift: the held applications whose open hold ends (each is
// the first now). move: the open holds that name another application now.
export interface HoldPlan {
  validId: string | null;
  hold: { id: string; validId: string }[];
  lift: string[];
  move: { id: string; validId: string }[];
}

// A held application is complete but on hold (A2): it counts as a member.
function isMember(member: HoldMember): boolean {
  const state = member.state === 'held' ? 'submitted' : member.state;
  return isApplicationComplete(state, member.paymentState);
}

function compareIds(a: string, b: string): number {
  const x = BigInt(a);
  const y = BigInt(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

// The earliest submittedAt first (A1); with the same time, the lower id.
function compareFirst(a: HoldMember, b: HoldMember): number {
  const time = a.submittedAt.getTime() - b.submittedAt.getTime();
  return time !== 0 ? time : compareIds(a.id, b.id);
}

export function holdPlanOf(members: readonly HoldMember[]): HoldPlan {
  const group = members.filter(isMember).sort(compareFirst);
  const first = group[0];
  if (first === undefined) return { validId: null, hold: [], lift: [], move: [] };
  const validId = first.id;
  const plan: HoldPlan = { validId, hold: [], lift: [], move: [] };
  if (first.state === 'held' && first.openHoldValidId !== null) plan.lift.push(first.id);
  for (const member of group.slice(1).sort((a, b) => compareIds(a.id, b.id))) {
    if (member.released) continue;
    if (member.state === 'submitted') {
      plan.hold.push({ id: member.id, validId });
    } else if (member.openHoldValidId !== null && member.openHoldValidId !== validId) {
      plan.move.push({ id: member.id, validId });
    }
  }
  return plan;
}
