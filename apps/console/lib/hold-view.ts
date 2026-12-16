// The pure functions of the held-application pages (R1-68, design §7, owner answer OQ10): the query
// of the list page, the links, the form errors before the call, the outcome of an answer of the
// admin group to a decision, and the words. The admin group checks each value and each permission
// again: these functions only decide what the page shows and when it calls the admin group. No
// 'server-only': the client form uses these functions. It imports no .server module as a value.
import { formatNumber } from '@prb/ui';
import { reasonError } from './drive-view';
import { HOLD_TEXT, wordOf } from './messages';

export const HOLD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HOLD_DECISIONS = ['release', 'cancel'] as const;
export type HoldDecision = (typeof HOLD_DECISIONS)[number];
export type HoldFormError = 'decision_required' | 'reason_required' | 'reason_too_long';
const FORM_ERRORS: readonly HoldFormError[] = [
  'decision_required',
  'reason_required',
  'reason_too_long',
];
export const HOLD_NOTICES = ['released', 'cancelled', 'already-decided'] as const;
export type HoldNoticeKey = (typeof HOLD_NOTICES)[number];

export interface HoldPartyView {
  applicationNo: string;
  submittedAt: string;
  registrationNo: string;
  name: string;
}

export interface HoldItemView {
  id: string;
  heldAt: string;
  trigger: string;
  held: HoldPartyView;
  valid: HoldPartyView;
}

export interface HoldListAnswer {
  items: HoldItemView[];
  nextCursor: string | null;
  total: number;
}

export interface HoldAnswer extends HoldItemView {
  status: string;
  decision: {
    decision: string;
    reason: string | null;
    decidedAt: string;
    decidedBy: { name: string } | null;
  } | null;
}

/** The answer of the admin group to a POST: the status and the body, or no answer. */
export type ActAnswer = { status: number; body: unknown } | { network: true };

type Params = Record<string, string | string[] | undefined>;

// The form of a drive code (DRIVE_CODE of admin-api.server.ts, the rule of the admin group) and of
// a cursor of the admin group.
const DRIVE = /^[a-z][a-z0-9_]{0,52}$/;
const CURSOR = /^[A-Za-z0-9_-]{1,400}\.[0-9a-f]{16}$/;
const QUERY_KEYS = ['drive', 'cursor'];

// The 1 value of a key: '' and no value are null; a key given 2 times is an error (undefined).
function single(params: Params, key: string): string | null | undefined {
  const value = params[key];
  if (Array.isArray(value)) return undefined;
  return value === undefined || value === '' ? null : value;
}

function oneOf<T extends string>(list: readonly T[], value: string): T | undefined {
  return list.find((known) => known === value);
}

/**
 * The query of /holds: the drive and the cursor. No drive: the drive form only. A key given 2
 * times, another key, a bad value, or a cursor with no drive: the error.
 */
export function holdQuery(
  params: Params,
): { drive: string | null; cursor: string | null } | { error: true } {
  const bad = { error: true } as const;
  if (Object.keys(params).some((key) => !QUERY_KEYS.includes(key))) return bad;
  const drive = single(params, 'drive');
  const cursor = single(params, 'cursor');
  if (drive === undefined || cursor === undefined) return bad;
  if (drive !== null && !DRIVE.test(drive)) return bad;
  if (cursor !== null && (drive === null || !CURSOR.test(cursor))) return bad;
  return { drive, cursor };
}

/** The link of the list of a drive: `/holds?drive=<d>[&cursor=<c>]`. */
export function holdListHref(drive: string, cursor: string | null): string {
  const query = new URLSearchParams({ drive });
  if (cursor !== null) query.set('cursor', cursor);
  return `/holds?${query.toString()}`;
}

/** The link of 1 hold: `/holds/<d>/<id in lower case>`. */
export function holdHref(drive: string, id: string): string {
  return `/holds/${drive}/${id.toLowerCase()}`;
}

/**
 * The errors of the decision form before the submit, in the order of the fields: the decision
 * (only a value of the closed list), then the reason (the rule of reasonError). An empty list: the
 * form can go.
 */
export function holdFormErrors(decision: string, reason: string): HoldFormError[] {
  const errors: HoldFormError[] = [];
  if (oneOf(HOLD_DECISIONS, decision) === undefined) errors.push('decision_required');
  const error = reasonError(reason);
  if (error !== null) errors.push(error);
  return errors;
}

/** The text of a form error. */
export function holdFormErrorText(error: HoldFormError): string {
  switch (error) {
    case 'decision_required':
      return HOLD_TEXT.selectDecision;
    case 'reason_required':
      return HOLD_TEXT.enterReason;
    case 'reason_too_long':
      return HOLD_TEXT.reasonTooLong;
  }
}

export type HoldOutcome =
  | { kind: 'notice'; notice: HoldNoticeKey }
  | { kind: 'form-error'; error: HoldFormError }
  | { kind: 'session-ended' }
  | { kind: 'no-access' }
  | { kind: 'not-found' }
  | { kind: 'failed' };

function errorCodeOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const { error } = body as { error?: unknown };
  return typeof error === 'string' ? error : undefined;
}

/**
 * What the console shows after an answer of the admin group to a decision. 200: released or
 * cancelled. 409 hold_already_decided: the notice already-decided. 422 with a reason code: the form
 * error. 401: session-ended. 403: no-access. 404: not-found. Each other answer: failed.
 */
export function holdOutcome(decision: HoldDecision, answer: ActAnswer): HoldOutcome {
  if (!('status' in answer)) return { kind: 'failed' };
  const { status, body } = answer;
  if (status === 200) {
    return { kind: 'notice', notice: decision === 'release' ? 'released' : 'cancelled' };
  }
  if (status === 401) return { kind: 'session-ended' };
  if (status === 403) return { kind: 'no-access' };
  if (status === 404) return { kind: 'not-found' };
  const code = errorCodeOf(body);
  if (status === 409 && code === 'hold_already_decided') {
    return { kind: 'notice', notice: 'already-decided' };
  }
  if (status === 422 && (code === 'reason_required' || code === 'reason_too_long')) {
    return { kind: 'form-error', error: code };
  }
  return { kind: 'failed' };
}

/** The word of a decision: 'Released', 'Cancelled', 'Lifted after an unlink'. */
export function decisionWordOf(decision: string): string {
  return wordOf(HOLD_TEXT.decisionWords, decision, HOLD_TEXT.unknown);
}

/** The word of the trigger of a hold. */
export function triggerWordOf(trigger: string): string {
  return wordOf(HOLD_TEXT.triggerWords, trigger, HOLD_TEXT.unknown);
}

/** The count of the open holds of the drive, with the Indian digit groups. */
export function holdCountText(total: number): string {
  return HOLD_TEXT.count(formatNumber(total), total === 1);
}

/** The notice of the query of a hold page: only a key of the closed list HOLD_NOTICES. */
export function readHoldNotice(params: Params): HoldNoticeKey | undefined {
  const value = single(params, 'notice');
  return typeof value === 'string' ? oneOf(HOLD_NOTICES, value) : undefined;
}

/**
 * The form errors of the query of a hold page: `form=decision` and `error` 1 or 2 times, each a
 * different code of the closed list. Another query: [].
 */
export function readHoldFormError(params: Params): HoldFormError[] {
  if (single(params, 'form') !== 'decision') return [];
  const raw = params.error;
  const values = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  if (values.length < 1 || values.length > 2 || new Set(values).size !== values.length) return [];
  const errors: HoldFormError[] = [];
  for (const value of values) {
    const error = oneOf(FORM_ERRORS, value);
    if (error === undefined) return [];
    errors.push(error);
  }
  return errors;
}
