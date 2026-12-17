'use client';
// The decision form of an open hold (R1-68): the 2 radios of the decision in a fieldset with a
// legend (ChoiceGroup of @prb/ui), the reason, and the hidden form token. A plain form POST to the
// act route, so that it works with no JavaScript (the act route then sends the errors of the form
// back to the page in the query, and this form shows them: serverErrors). With JavaScript the form
// checks first: the ErrorSummary takes the focus (the decision error first), each bad field has
// aria-invalid, the title starts with "Error: ", and the typed text stays. The pattern of
// PairActionForm of R1-26.
import { ChoiceGroup, ErrorSummary, Icon } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type SyntheticEvent } from 'react';
import { holdFormErrorText, holdFormErrors, type HoldFormError } from '../../lib/hold-view';
import { HOLD_TEXT } from '../../lib/messages';
import { SubmitOnceButton, useSubmitOnce } from '../drives/SubmitOnceButton';
import { fieldText, useFormErrors, type ShownError } from '../sign-in/useFormErrors';

// The id of the first radio (ChoiceGroup gives the first input the id of the name) and of the
// reason: the links of the ErrorSummary.
const DECISION_FIELD = 'decision';
const REASON_FIELD = 'hold-reason';

export function HoldDecisionForm({
  url,
  token,
  serverErrors,
}: {
  /** The act route of the hold. */
  url: string;
  token: string;
  /** The errors of the act route (the path with no script). */
  serverErrors?: readonly HoldFormError[] | undefined;
}): ReactElement {
  const errors = useFormErrors();
  const once = useSubmitOnce();
  const shownServerErrors = useRef(false);

  const shown = (codes: readonly HoldFormError[]): ShownError[] =>
    codes.map((code) => ({
      field: code === 'decision_required' ? DECISION_FIELD : REASON_FIELD,
      message: holdFormErrorText(code),
    }));

  // The errors of the act route go into the state of the form after the load (the title too).
  useEffect(() => {
    if (serverErrors === undefined || serverErrors.length === 0 || shownServerErrors.current) {
      return;
    }
    shownServerErrors.current = true;
    errors.show(shown(serverErrors));
  });

  const fromServer = errors.attempt === 0 && serverErrors !== undefined && serverErrors.length > 0;
  const summary = fromServer ? shown(serverErrors) : errors.summary;
  const errorOf = (field: string): string | undefined =>
    fromServer ? summary.find((error) => error.field === field)?.message : errors.errorOf(field);
  const reasonError = errorOf(REASON_FIELD);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const data = new FormData(event.currentTarget);
    const checked = holdFormErrors(fieldText(data, 'decision'), fieldText(data, 'reason'));
    if (checked.length > 0) {
      event.preventDefault();
      errors.show(shown(checked));
      return;
    }
    once.guard(event);
  };

  return (
    <section aria-labelledby="decide-heading">
      <h2 id="decide-heading">{HOLD_TEXT.formHeading}</h2>
      <form method="post" action={url} className="rb-form" noValidate onSubmit={onSubmit}>
        <ErrorSummary key={errors.attempt} errors={summary} />
        <input type="hidden" name="token" value={token} />
        <div
          className={errorOf(DECISION_FIELD) === undefined ? 'rb-field' : 'rb-field rb-field-error'}
        >
          <ChoiceGroup
            type="radio"
            name="decision"
            legend={HOLD_TEXT.legend}
            required
            error={errorOf(DECISION_FIELD)}
            options={[
              { value: 'release', label: HOLD_TEXT.release },
              { value: 'cancel', label: HOLD_TEXT.cancel },
            ]}
          />
        </div>
        <div className={reasonError === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
          <label className="rb-label" htmlFor={REASON_FIELD}>
            {HOLD_TEXT.reasonField}
            <span className="rb-req" aria-hidden="true">
              *
            </span>
          </label>
          <textarea
            className="rb-input rb-textarea"
            id={REASON_FIELD}
            name="reason"
            rows={4}
            required
            aria-invalid={reasonError === undefined ? undefined : 'true'}
            aria-describedby={reasonError === undefined ? undefined : `${REASON_FIELD}-error`}
          />
          {reasonError === undefined ? null : (
            <p className="rb-error-msg" id={`${REASON_FIELD}-error`}>
              <Icon name="alert" />
              {reasonError}
            </p>
          )}
        </div>
        <div className="rb-actions">
          <SubmitOnceButton label={HOLD_TEXT.save} variant="primary" submitted={once.submitted} />
        </div>
      </form>
    </section>
  );
}
