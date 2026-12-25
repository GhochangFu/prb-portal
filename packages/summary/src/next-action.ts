// R1-23: the next action of an application on "My applications" (design 6.4). A pure function of
// the values of the candidate summary and of the drive window: no database, no clock.
// "Complete" = state submitted and payment state not_required or paid (shared values of R1-69,
// isApplicationComplete of @prb/application/form).
// No payment now (owner decision of 2026-12-15): a fee that is due gives an inactive action only.
// An unknown state or payment state gives no action; it does not throw.
// R1-22 (item plan P21): a complete application gets the link "Edit the application" (the key
// `edit` of download) while the edit window of its drive is open and an edit is left. The caller
// gives the window state and the edits that are left: from the edit count of the summary (R1-84) and
// the edit window of the application's own drive version (R1-86).
import { isApplicationComplete } from '@prb/application/form';

export interface NextActionInput {
  driveCode: string;
  state: string | null;
  paymentState: string | null;
  windowOpen: boolean;
  /** The portal path of the application PDF (R1-17), or null. */
  pdfHref: string | null;
  /** R1-22: the edit window of the drive is open, and the edits that are left. */
  edit?: { open: boolean; editsLeft: number };
}

/** The `href` has no language part: the portal adds it. */
export type NextAction =
  | { kind: 'continue'; href: string }
  | { kind: 'download'; href: string; edit?: string }
  | { kind: 'pay'; inactive: true }
  | { kind: 'none' };

/** The kind of an application from the summary values: the 1 rule of the state text and of the
 * next action. Exact match only; each other pair is 'other' (also 'held' of R1-68: "In process").
 * 'cancelled': a held application that the PRB admin cancelled (R1-68). */
export type ApplicationKind = 'draft' | 'complete' | 'feeDue' | 'cancelled' | 'other';

export function applicationKindOf(
  state: string | null,
  paymentState: string | null,
): ApplicationKind {
  if (state === 'draft') return 'draft';
  if (state === 'cancelled') return 'cancelled';
  if (state !== 'submitted' || paymentState === null) return 'other';
  if (isApplicationComplete(state, paymentState)) return 'complete';
  return paymentState === 'pending' ? 'feeDue' : 'other';
}

/** `/drives/<code>/apply` */
export function applicationHref(driveCode: string): string {
  return `/drives/${encodeURIComponent(driveCode)}/apply`;
}

/** `/drives/<code>/apply?section=submitted` */
export function confirmationHref(driveCode: string): string {
  return `${applicationHref(driveCode)}?section=submitted`;
}

/** `/drives/<code>/apply?section=edit` (R1-22) */
export function editHref(driveCode: string): string {
  return `${applicationHref(driveCode)}?section=edit`;
}

// A path of the portal: it starts with 1 slash (no open redirect).
function portalPath(value: string | null): string | null {
  return value !== null && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

export function nextActionOf(input: NextActionInput): NextAction {
  const { driveCode, state, paymentState, windowOpen, pdfHref, edit } = input;
  switch (applicationKindOf(state, paymentState)) {
    case 'draft':
      return windowOpen ? { kind: 'continue', href: applicationHref(driveCode) } : { kind: 'none' };
    case 'complete': {
      const href = portalPath(pdfHref) ?? confirmationHref(driveCode);
      return edit !== undefined && edit.open && edit.editsLeft > 0
        ? { kind: 'download', href, edit: editHref(driveCode) }
        : { kind: 'download', href };
    }
    case 'feeDue':
      // No payment now (owner decision of 2026-12-15): the action is text only.
      return { kind: 'pay', inactive: true };
    case 'cancelled':
    case 'other':
      return { kind: 'none' };
  }
}
