// The application of the candidate in a drive, for the pages of the advertisements (R1-143): a
// drive that has one shows its state and its link, and never "Start application". No server import: a
// client component uses the names of DriveCard.tsx.
import { applicationKindOf } from '@prb/summary/next-action';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { languageHref, PORTAL_ROUTES, type Lang, type MessageKey } from '@prb/ui';
import { actionHref } from '../../lib/application-paths';
import { sectionHref, SUBMITTED_STEP } from '../../lib/drive-paths';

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
