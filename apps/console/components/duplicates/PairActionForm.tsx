'use client';
// An action form of the pair page (R1-26): the confirm, the refusal, or the unlink of a confirmed
// pair (R1-50) with its reason code. A plain form POST to the act route with the hidden fields
// action and token (and the filters of the queue, so that the act route sends them back to the
// page for the link "Back to the queue"), so that it works with no JavaScript (the act route then sends the errors of
// the form back to the page in the query, and this form shows them: serverErrors). With
// JavaScript the form checks first: the ErrorSummary takes the focus (the reason code error
// first), each bad field has aria-invalid and aria-describedby, the title starts with "Error: ",
// and the typed text stays. The pattern of ReasonForm of R1-29.
import { ErrorSummary, Icon } from '@prb/ui';
import { useEffect, useRef, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import {
  UNLINK_CODES,
  formErrorText,
  pairFormErrors,
  reasonCodeWord,
  type DuplicateAction,
  type FormErrorCode,
} from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';
import { SubmitOnceButton, useSubmitOnce } from '../drives/SubmitOnceButton';
import { fieldText, useFormErrors, type ShownError } from '../sign-in/useFormErrors';

const CODE_FIELD = 'unlink-code';

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  children: (invalid: 'true' | undefined, describedBy: string | undefined) => ReactNode;
}): ReactElement {
  const errorId = `${id}-error`;
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={id}>
        {label}
        <span className="rb-req" aria-hidden="true">
          *
        </span>
      </label>
      {children(
        error === undefined ? undefined : 'true',
        error === undefined ? undefined : errorId,
      )}
      {error === undefined ? null : (
        <p className="rb-error-msg" id={errorId}>
          <Icon name="alert" />
          {error}
        </p>
      )}
    </div>
  );
}

export function PairActionForm({
  url,
  action,
  token,
  id,
  fieldLabel,
  label,
  variant,
  serverErrors,
  queue = [],
}: {
  /** The act route of the pair. */
  url: string;
  action: DuplicateAction;
  token: string;
  /** The id of the reason field (the link of the ErrorSummary). */
  id: string;
  fieldLabel: string;
  label: string;
  variant: 'primary' | 'secondary' | 'danger';
  /** The errors of the act route for this form (the path with no script). */
  serverErrors?: readonly FormErrorCode[] | undefined;
  /**
   * The filters of the queue (queueFields of a parsed state), sent back to the pair page after the
   * action. Not part of what the token authorizes: the act route parses them again.
   */
  queue?: readonly (readonly [string, string])[];
}): ReactElement {
  const errors = useFormErrors();
  const once = useSubmitOnce();
  const shownServerErrors = useRef(false);

  // The field of each error: the reason code error at the select, each other at the reason.
  const shown = (codes: readonly FormErrorCode[]): ShownError[] =>
    codes.map((code) => ({
      field: code === 'reason_code_invalid' ? CODE_FIELD : id,
      message: formErrorText(code),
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

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const data = new FormData(event.currentTarget);
    const checked = pairFormErrors(
      action,
      fieldText(data, 'reasonCode'),
      fieldText(data, 'reason'),
    );
    if (checked.length > 0) {
      event.preventDefault();
      errors.show(shown(checked));
      return;
    }
    once.guard(event);
  };

  return (
    <form method="post" action={url} className="rb-form" noValidate onSubmit={onSubmit}>
      <ErrorSummary key={errors.attempt} errors={summary} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="token" value={token} />
      {queue.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {action === 'unlink' ? (
        <Field id={CODE_FIELD} label={DUPLICATE_TEXT.reasonCode} error={errorOf(CODE_FIELD)}>
          {(invalid, describedBy) => (
            <select
              className="rb-select"
              id={CODE_FIELD}
              name="reasonCode"
              defaultValue=""
              required
              aria-invalid={invalid}
              aria-describedby={describedBy}
            >
              <option value="">{DUPLICATE_TEXT.selectReasonCode}</option>
              {UNLINK_CODES.map((code) => (
                <option key={code} value={code}>
                  {reasonCodeWord(code)}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <Field id={id} label={fieldLabel} error={errorOf(id)}>
        {(invalid, describedBy) => (
          <textarea
            className="rb-input rb-textarea"
            id={id}
            name="reason"
            rows={4}
            required
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        )}
      </Field>
      <div className="rb-actions">
        <SubmitOnceButton label={label} variant={variant} submitted={once.submitted} />
      </div>
    </form>
  );
}
