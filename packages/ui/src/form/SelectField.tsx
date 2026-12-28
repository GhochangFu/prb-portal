// A native select for a list of 8 or more fixed options (design system SelectField).
import type { ReactElement } from 'react';
import type { Lang } from '../text/i18n.js';
import { describedBy, ErrorMessage, RequiredMark } from './parts.js';

export interface SelectFieldProps {
  id: string;
  label: string;
  lang?: Lang | undefined;
  hint?: string | undefined;
  /** The hint is under the control (R1-142): the boxes of a row of the grid stay level. */
  hintBelow?: boolean | undefined;
  error?: string | undefined;
  required?: boolean | undefined;
  name?: string | undefined;
  /** The first option, with an empty value: "Select district". */
  placeholder?: string | undefined;
  /** An option with lang has the attribute lang (for example an English name on a Bengali page). */
  options: readonly { value: string; label: string; lang?: Lang | undefined }[];
  defaultValue?: string | undefined;
  /** The select has the attribute disabled (for example a dependent select with no parent). */
  disabled?: boolean | undefined;
  /** Called at each change event of the select, with the new value. */
  onValueChange?: ((value: string) => void) | undefined;
}

/** With a placeholder and no value, the empty first option is selected. */
export function SelectField(props: SelectFieldProps): ReactElement {
  const { id, label, lang = 'en', hint, error, required = false, placeholder, options } = props;
  const { onValueChange } = props;
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  const defaultValue = props.defaultValue ?? (placeholder === undefined ? undefined : '');
  const hintText =
    hint === undefined ? null : (
      <p className="rb-hint" id={hintId}>
        {hint}
      </p>
    );
  const below = props.hintBelow === true;
  return (
    <div className={error === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
      <label className="rb-label" htmlFor={id}>
        {label}
        <RequiredMark required={required} lang={lang} />
      </label>
      {below ? null : hintText}
      <select
        className="rb-select"
        id={id}
        name={props.name}
        required={required}
        defaultValue={defaultValue}
        disabled={props.disabled}
        onChange={
          onValueChange === undefined
            ? undefined
            : (event) => {
                onValueChange(event.currentTarget.value);
              }
        }
        aria-invalid={error === undefined ? undefined : 'true'}
        aria-describedby={describedBy(hintId, errorId)}
      >
        {placeholder === undefined ? null : <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} lang={option.lang}>
            {option.label}
          </option>
        ))}
      </select>
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
      {below ? hintText : null}
    </div>
  );
}
