// A native select for a list of 8 or more fixed options (design system SelectField).
import type { ReactElement } from 'react';
import type { Lang } from '../text/i18n.js';
import { describedBy, ErrorMessage, RequiredMark } from './parts.js';

export interface SelectFieldProps {
  id: string;
  label: string;
  lang?: Lang | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  required?: boolean | undefined;
  name?: string | undefined;
  /** The first option, with an empty value: "Select district". */
  placeholder?: string | undefined;
  options: readonly { value: string; label: string }[];
  defaultValue?: string | undefined;
}

/** With a placeholder and no value, the empty first option is selected. */
export function SelectField(props: SelectFieldProps): ReactElement {
  const { id, label, lang = 'en', hint, error, required = false, placeholder, options } = props;
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  const defaultValue = props.defaultValue ?? (placeholder === undefined ? undefined : '');
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={id}>
        {label}
        <RequiredMark required={required} lang={lang} />
      </label>
      {hint === undefined ? null : (
        <p className="rb-hint" id={hintId}>
          {hint}
        </p>
      )}
      <select
        className="rb-select"
        id={id}
        name={props.name}
        required={required}
        defaultValue={defaultValue}
        aria-invalid={error === undefined ? undefined : 'true'}
        aria-describedby={describedBy(hintId, errorId)}
      >
        {placeholder === undefined ? null : <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </div>
  );
}
