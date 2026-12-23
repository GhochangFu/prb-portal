// The text area of a reason with its hint and error (R1-105): the classes of the design system
// fields, because @prb/ui has no text area.
import { Icon } from '@prb/ui';
import type { ReactElement } from 'react';

export function ReasonField({
  id,
  label,
  hint,
  error,
}: {
  id: string;
  label: string;
  hint?: string;
  error: string | undefined;
}): ReactElement {
  const described = [
    hint === undefined ? '' : `${id}-hint`,
    error === undefined ? '' : `${id}-error`,
  ]
    .filter((part) => part !== '')
    .join(' ');
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={id}>
        {label}
        <span className="rb-req" aria-hidden="true">
          *
        </span>
      </label>
      {hint === undefined ? null : (
        <p className="rb-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      <textarea
        className="rb-input rb-textarea"
        id={id}
        name="reason"
        rows={4}
        required
        autoComplete="off"
        aria-invalid={error === undefined ? undefined : 'true'}
        aria-describedby={described === '' ? undefined : described}
      />
      {error === undefined ? null : (
        <p className="rb-error-msg" id={`${id}-error`}>
          <Icon name="alert" />
          {error}
        </p>
      )}
    </div>
  );
}
