// The pure functions of the staff lock page (R1-116): the checks of the form before a call, the
// outcome of each answer of the admin group, and the closed list of the notices. No 'server-only':
// the form uses them. The admin group checks each value and the permission again.
import {
  candidateHref,
  FIELD,
  lengthOf,
  REASON_MAX,
  refusalOf,
  type Checked,
  type ClosingDriveView,
  type ContactAnswer,
  type ContactOutcome,
  type FieldProblem,
} from './contact-view';
import { CONTACT_TEXT, LOCK_TEXT } from './messages';

export type LockAction = 'lock' | 'unlock';
export const LOCK_ACTIONS: readonly LockAction[] = ['lock', 'unlock'];

export interface LockDetails {
  lockedAt: string;
  lockedByName: string;
  reason: string;
}

/** The answer of GET /admin/v1/candidate-locks/:id. */
export interface LockStateView {
  candidateId: string;
  registrationNo: string;
  name: string;
  lock: LockDetails | null;
  closingDrives: ClosingDriveView[];
}

export function readLockAction(value: string): LockAction | null {
  return LOCK_ACTIONS.find((action) => action === value) ?? null;
}

/** The body, or the errors: the reason, then the confirmation. */
export function validateLock(
  action: LockAction,
  input: { reason: string; confirmed: boolean },
): Checked {
  const errors: FieldProblem[] = [];
  const reason = input.reason.trim();
  if (reason === '') {
    errors.push({ field: FIELD.reason, message: LOCK_TEXT[action].enterReason });
  } else if (lengthOf(reason) > REASON_MAX) {
    errors.push({ field: FIELD.reason, message: CONTACT_TEXT.reasonTooLong });
  }
  if (!input.confirmed) {
    errors.push({ field: FIELD.confirm, message: LOCK_TEXT[action].confirmError });
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, body: { reason } };
}

export function lockOutcome(action: LockAction, answer: ContactAnswer): ContactOutcome {
  if (!('status' in answer) || answer.status !== 204) return refusalOf(answer);
  return { kind: action === 'lock' ? 'locked' : 'unlocked' };
}

export function lockHref(candidateId: string): string {
  return `${candidateHref(candidateId)}/lock`;
}

export type LockNoticeKey = keyof typeof LOCK_TEXT.notices;

/** The notice of an outcome that ends on the page with the current state, or undefined. */
export function lockNoticeOf(outcome: ContactOutcome): LockNoticeKey | undefined {
  if (outcome.kind === 'locked' || outcome.kind === 'unlocked') return outcome.kind;
  if (outcome.kind !== 'error') return undefined;
  if (outcome.code === 'already_locked') return 'already-locked';
  return outcome.code === 'not_locked' ? 'not-locked' : undefined;
}

const LOCKED_NOTICES: ReadonlySet<string> = new Set<LockNoticeKey>(['locked', 'already-locked']);

/**
 * The notice of the query: only a key of the closed list, and only when it agrees with the state. A
 * reload after another super admin changed the state shows no old notice.
 */
export function readLockNotice(
  params: Record<string, string | string[] | undefined>,
  locked: boolean,
): LockNoticeKey | undefined {
  const { notice } = params;
  return typeof notice === 'string' &&
    Object.hasOwn(LOCK_TEXT.notices, notice) &&
    LOCKED_NOTICES.has(notice) === locked
    ? (notice as LockNoticeKey)
    : undefined;
}
