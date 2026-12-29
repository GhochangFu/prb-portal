// The candidate's own applications for the messages about a changed profile (R1-147, owner decision
// of 2026-12-29): plain data, so that a server page can give it to a form (a client component).
import type { ApplicationListItem } from '@prb/summary/applications-response';
import type { Lang } from '@prb/ui';

export interface SubmittedApplication {
  name: string;
  applicationNo: string;
}

export interface ProfileApplications {
  /** They keep the profile of the submit, also when they are held or cancelled. */
  submitted: readonly SubmittedApplication[];
  /** The drafts of the open drives: they use the profile of today. */
  inProgress: readonly { name: string }[];
}

export const NO_APPLICATIONS: ProfileApplications = { submitted: [], inProgress: [] };

/**
 * The 2 groups of the list. An application with a number is submitted. A draft is in progress only
 * when the candidate can continue it: a draft of a closed drive is in no group.
 */
export function profileApplicationsOf(
  items: readonly ApplicationListItem[],
  lang: Lang,
): ProfileApplications {
  return {
    submitted: items.flatMap(({ applicationNo, names }) =>
      applicationNo === null ? [] : [{ name: names[lang], applicationNo }],
    ),
    inProgress: items.flatMap(({ applicationNo, names, nextAction }) =>
      applicationNo === null && nextAction.kind === 'continue' ? [{ name: names[lang] }] : [],
    ),
  };
}
