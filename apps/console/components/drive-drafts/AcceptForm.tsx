'use client';
// The accept of the changed results of a draft (R1-108, owner answer Q5): 1 reason for the marked
// results, or for each result that the page shows. "Accept the selected results" is the first
// submit button, because the Enter key uses the first one. The hidden list names the results of
// the page: the admin group compares each one with the present list.
import { Button, ErrorSummary, formatNumber } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { RESULTS_MAX } from '../../lib/draft-view';
import { ReasonField } from '../contact/ReasonField';
import { SectionError } from './SeatPostCells';
import { useReasonForm, type ReasonFormError } from './useReasonForm';

const REASON = 'accept-reason';
/** The ID of the heading of the list: the target of the error of an empty choice. */
export const RESULTS_ID = 'results';

const checkChoice = (data: FormData): ReasonFormError[] =>
  data.get('step') === 'selected' && data.getAll('id').length === 0
    ? [{ field: RESULTS_ID, message: DRAFT_TEXT.formErrors.no_result }]
    : [];

export function AcceptForm({
  url,
  token,
  revision,
  ids,
  reasonMissing,
  children,
}: {
  /** The act route of the draft. */
  url: string;
  token: string;
  /** The revision of the list. */
  revision: number;
  /** The candidates of the list. */
  ids: readonly string[];
  reasonMissing: boolean;
  /** The list, with a box for each candidate. */
  children: ReactNode;
}): ReactElement {
  const form = useReasonForm(REASON, reasonMissing, checkChoice);
  // More results need more than 1 accept.
  const shown = ids.slice(0, RESULTS_MAX);
  const allText = shown.length < ids.length ? DRAFT_TEXT.acceptFirst : DRAFT_TEXT.acceptAll;
  return (
    <form method="post" action={url} noValidate onSubmit={form.onSubmit}>
      <ErrorSummary key={form.attempt} errors={form.errors} />
      <SectionError field={RESULTS_ID} errorOf={form.errorOf} />
      <input type="hidden" name="action" value="accept" />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="revision" value={String(revision)} />
      {shown.map((id) => (
        <input key={id} type="hidden" name="shown" value={id} />
      ))}
      <p>
        <a href="#accept">{DRAFT_TEXT.toAccept}</a>
      </p>
      {children}
      <div className="rb-form draft-accept">
        <h2 id="accept" tabIndex={-1}>
          {DRAFT_TEXT.acceptHeading}
        </h2>
        <ReasonField
          id={REASON}
          label={DRAFT_TEXT.reason}
          hint={DRAFT_TEXT.acceptReasonHint}
          error={form.errorOf(REASON)}
        />
        <div className="rb-actions">
          <Button
            type="submit"
            variant="primary"
            name="step"
            value="selected"
            inactive={form.submitted}
          >
            {DRAFT_TEXT.acceptSelected}
          </Button>
          <Button
            type="submit"
            variant="secondary"
            name="step"
            value="all"
            inactive={form.submitted}
          >
            {allText(formatNumber(shown.length))}
          </Button>
        </div>
      </div>
    </form>
  );
}
