'use client';
// An action form of the drive configuration (R1-29) with a reason: the refusal of a version, the
// approval or the refusal of a re-check, and the withdraw of an approved version (R1-56). Also the
// discard of a configuration draft (R1-108) and the removal of an official PDF (R1-131). A plain form POST to the act route with the hidden
// fields action and token, so that it works with no JavaScript (the act route then sends the
// notice of a reason that is not valid back to the page, and this form shows it). With JavaScript
// the form checks the reason first: the ErrorSummary takes the focus, the field has aria-invalid
// and aria-describedby, the title starts with "Error: ", and the typed text stays.
import { ChoiceGroup, ErrorSummary, Icon, t } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type SyntheticEvent } from 'react';
import type { DriveAction } from '../../lib/admin-api.server';
import { REASON_MAX, reasonError, type ReasonNotice } from '../../lib/drive-view';
import { TEXT } from '../../lib/messages';
import { fieldText, useFormErrors } from '../sign-in/useFormErrors';
import { SubmitOnceButton, useSubmitOnce } from './SubmitOnceButton';

// The text of an error of the reason. required: the text of a missing reason of the form.
function messageOf(error: ReasonNotice, required: string): string {
  return error === 'reason_required' ? required : TEXT.reasonTooLong;
}

// A required reason: not empty and not too long. An optional reason: only not too long.
function checkReason(text: string, required: boolean): ReasonNotice | null {
  if (required) return reasonError(text);
  return Array.from(text).length > REASON_MAX ? 'reason_too_long' : null;
}

export function ReasonForm({
  url,
  action,
  token,
  id,
  label,
  fieldLabel,
  required,
  variant,
  serverError,
  requiredMessage = TEXT.reasonRequired,
  hint,
  revision,
  seenState,
  recheckId,
  tick,
}: {
  /** The act route of the version or of the draft. */
  url: string;
  action:
    | Extract<DriveAction, 'refuse' | 'recheck-approve' | 'recheck-refuse' | 'withdraw'>
    | 'discard'
    | 'remove';
  token: string;
  /** The id of the reason field (the link of the ErrorSummary). */
  id: string;
  label: string;
  fieldLabel: string;
  required: boolean;
  variant: 'primary' | 'secondary' | 'danger';
  /** The notice of the page after a reason that the act route refused (the path with no script). */
  serverError?: ReasonNotice | undefined;
  /** The text of a missing reason (default: the text of a missing refusal reason). */
  requiredMessage?: string;
  /** A text under the label, linked to the field with aria-describedby. */
  hint?: string;
  /** The revision of the draft that the person saw. */
  revision?: number;
  /** The state of the official PDF that the person saw (R1-131). */
  seenState?: 'waiting' | 'public';
  /** The ID of the re-check list that the person saw (R1-92). */
  recheckId?: string;
  /** A tick under the reason (R1-92). It is never set at the start; its value is `yes`. */
  tick?: { name: string; legend: string; label: string; hint: string };
}): ReactElement {
  const errors = useFormErrors();
  const once = useSubmitOnce();
  const shownServerError = useRef(false);

  // The error of the act route goes into the state of the form after the load (the title too).
  useEffect(() => {
    if (serverError === undefined || shownServerError.current) return;
    shownServerError.current = true;
    errors.show([{ field: id, message: messageOf(serverError, requiredMessage) }]);
  }, [serverError, id, errors, requiredMessage]);

  const fromServer = errors.attempt === 0 && serverError !== undefined;
  const summary = fromServer
    ? [{ field: id, message: messageOf(serverError, requiredMessage) }]
    : errors.summary;
  const error = fromServer ? messageOf(serverError, requiredMessage) : errors.errorOf(id);
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [
    ...(hint === undefined ? [] : [hintId]),
    ...(error === undefined ? [] : [errorId]),
  ].join(' ');

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const checked = checkReason(fieldText(new FormData(event.currentTarget), 'reason'), required);
    if (checked !== null) {
      event.preventDefault();
      errors.show([{ field: id, message: messageOf(checked, requiredMessage) }]);
      return;
    }
    once.guard(event);
  };

  return (
    <form method="post" action={url} className="rb-form" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={summary} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="token" value={token} />
      {revision === undefined ? null : (
        <input type="hidden" name="revision" value={String(revision)} />
      )}
      {recheckId === undefined ? null : <input type="hidden" name="recheckId" value={recheckId} />}
      {seenState === undefined ? null : <input type="hidden" name="state" value={seenState} />}
      <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
        <label className="rb-label" htmlFor={id}>
          {fieldLabel}
          {required ? (
            <span className="rb-req" aria-hidden="true">
              *
            </span>
          ) : (
            <>
              {' '}
              <span className="rb-optional">{t('en', 'field.optional')}</span>
            </>
          )}
        </label>
        {hint === undefined ? null : (
          <p className="rb-hint" id={hintId}>
            {hint}
          </p>
        )}
        <textarea
          className="rb-input rb-textarea"
          id={id}
          name="reason"
          rows={4}
          required={required}
          aria-invalid={error === undefined ? undefined : 'true'}
          aria-describedby={describedBy === '' ? undefined : describedBy}
        />
        {error === undefined ? null : (
          <p className="rb-error-msg" id={errorId}>
            <Icon name="alert" />
            {error}
          </p>
        )}
      </div>
      {tick === undefined ? null : (
        <div className="rb-field">
          <ChoiceGroup
            type="checkbox"
            name={tick.name}
            legend={tick.legend}
            hint={tick.hint}
            options={[{ value: 'yes', label: tick.label }]}
          />
        </div>
      )}
      <div className="rb-actions">
        <SubmitOnceButton label={label} variant={variant} submitted={once.submitted} />
      </div>
    </form>
  );
}
