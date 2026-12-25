// R1-22 (plan Task 8): the text of an answer of the edit routes. The API gives a code; the page
// shows a text of a key in English or Bengali, never the code or the status (design §16).
import type { MessageKey } from '@prb/ui';

/** An answer of an edit route that is not a success, or a request with no answer. */
export type EditAnswer = { status: number; code: string | null } | { network: true };

export type EditOutcome =
  /** Show the text. */
  | { kind: 'text'; key: MessageKey }
  /** 401: go to the log-in page with the return path. */
  | { kind: 'logIn' }
  /** The view of the page is old: show the text and load the latest view. */
  | { kind: 'reload'; key: MessageKey };

const TEXTS: Readonly<Record<string, MessageKey>> = {
  otp_invalid: 'edit.error.otp',
  verification_invalid: 'edit.error.verification',
  too_many_requests: 'edit.error.otpWait',
  // R1-122: the text has {contact}, the contact of the helpdesk.
  daily_limit_reached: 'edit.error.otpDayLimit',
  not_eligible: 'edit.error.notEligible',
  field_not_editable: 'edit.error.field',
  draft_invalid: 'edit.error.value',
  category_change_not_allowed: 'edit.error.category',
  no_change: 'edit.error.noChange',
  fee_change_not_supported: 'edit.error.fee',
  document_needed: 'edit.error.document',
};

/** The codes that say the view of the page is old; the page loads the latest view. */
const RELOADS: Readonly<Record<string, MessageKey>> = {
  application_changed: 'apply.changed',
  edit_limit_reached: 'edit.used',
  edit_window_closed: 'edit.error.unavailable',
  edit_window_not_open: 'edit.error.unavailable',
  edit_not_available: 'edit.error.unavailable',
  application_held: 'edit.error.unavailable',
  application_cancelled: 'edit.error.unavailable',
  application_not_submitted: 'edit.error.unavailable',
  application_not_found: 'edit.error.unavailable',
};

/** true: the code is a refusal of the edit, with a text of its own (the upload calls, R1-85). */
export function isEditRefusal(code: string): boolean {
  return Object.hasOwn(RELOADS, code) || Object.hasOwn(TEXTS, code);
}

export function editOutcomeOf(answer: EditAnswer): EditOutcome {
  if ('network' in answer) return { kind: 'text', key: 'edit.error.generic' };
  if (answer.status === 401) return { kind: 'logIn' };
  const code = answer.code ?? '';
  if (Object.hasOwn(RELOADS, code)) return { kind: 'reload', key: RELOADS[code] as MessageKey };
  if (Object.hasOwn(TEXTS, code)) return { kind: 'text', key: TEXTS[code] as MessageKey };
  return { kind: 'text', key: 'edit.error.generic' };
}
