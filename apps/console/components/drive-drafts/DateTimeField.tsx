// A date and time of a configuration draft (R1-108): Indian time with seconds. The browser chooses
// how its input shows a time, so the saved time is also there as text.
import { Icon } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { fieldLabel, istInputOf, istTextOf } from '../../lib/draft-view';

export function DateTimeField({
  id,
  stored,
  error,
}: {
  /** The name of the field: 'dates-opensAt'. */
  id: string;
  /** The stored time; '' for none. */
  stored: string;
  error: string | undefined;
}): ReactElement {
  const saved = istTextOf(stored);
  const described = [
    ...(saved === null ? [] : [`${id}-hint`]),
    ...(error === undefined ? [] : [`${id}-error`]),
  ].join(' ');
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={id}>
        {fieldLabel(id)}
        <span className="rb-req" aria-hidden="true">
          *
        </span>
      </label>
      {saved === null ? null : (
        <p className="rb-hint" id={`${id}-hint`}>
          {DRAFT_TEXT.savedValue(saved)}
        </p>
      )}
      <input
        className="rb-input rb-w-md draft-time"
        id={id}
        name={id}
        type="datetime-local"
        step="1"
        required
        autoComplete="off"
        defaultValue={istInputOf(stored)}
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
