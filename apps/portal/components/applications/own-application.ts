// The application of the candidate in a drive, for the pages of the advertisements (R1-143): a
// drive that has one shows its state and its link, and never "Start application".
import { applicationKindOf } from '@prb/summary/next-action';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { languageHref, PORTAL_ROUTES, type Lang, type MessageKey } from '@prb/ui';
import { actionHref } from '../../lib/application-paths';
import { loadApplications } from '../../lib/candidate-api.server';
import { sectionHref, SUBMITTED_STEP } from '../../lib/drive-paths';
import { logFailure } from '../../lib/failure-log.server';

/** The request stops after this time: an advertisement must not wait for a slow API. */
const TIMEOUT_MS = 4000;

/**
 * The applications of the session. A failed request gives no application and 1 log line: the pages
 * then show "Start application", and the apply page opens the application that exists.
 */
export async function loadOwnApplications(
  token: string | undefined,
): Promise<readonly ApplicationListItem[] | 'unauthorized'> {
  try {
    const loaded = await loadApplications(token, TIMEOUT_MS);
    return loaded.status === 'ok' ? loaded.value.applications : 'unauthorized';
  } catch (error) {
    logFailure('own_applications_failed', error);
    return [];
  }
}

/** The link of the application, or null: a draft whose window is closed has no action. */
export function ownApplicationLink(
  { driveCode, state, paymentState, nextAction }: ApplicationListItem,
  lang: Lang,
): { key: MessageKey; href: string } | null {
  switch (applicationKindOf(state, paymentState)) {
    case 'draft':
      return nextAction.kind === 'continue'
        ? { key: 'applications.action.continue', href: actionHref(nextAction.href, lang) }
        : null;
    case 'complete':
    case 'feeDue':
      return {
        key: 'applications.action.view',
        href: sectionHref(driveCode, SUBMITTED_STEP, lang),
      };
    default:
      // For example held or cancelled: My applications shows the state.
      return {
        key: 'applications.action.view',
        href: languageHref(PORTAL_ROUTES.applications, lang),
      };
  }
}
