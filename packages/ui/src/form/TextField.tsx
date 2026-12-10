// A single-line text input with its label, hint and error (design system TextField).
import type { ReactElement } from 'react';
import type { Lang } from '../text/i18n.js';
import { describedBy, ErrorMessage, RequiredMark } from './parts.js';

export interface TextFieldProps {
  id: string;
  label: string;
  lang?: Lang | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  prefix?: string | undefined;
  suffix?: string | undefined;
  required?: boolean | undefined;
  width?: 'xs' | 'sm' | 'md' | undefined;
  name?: string | undefined;
  type?: 'text' | 'email' | 'tel' | 'password' | undefined;
  autoComplete?: string | undefined;
  inputMode?: 'numeric' | 'decimal' | 'text' | 'email' | 'tel' | undefined;
  maxLength?: number | undefined;
  defaultValue?: string | undefined;
  readOnly?: boolean | undefined;
  spellCheck?: boolean | undefined;
}

/** Order: label, hint, input, error. The error is directly under the input that it is about. */
export function TextField(props: TextFieldProps): ReactElement {
  const { id, label, lang = 'en', hint, error, prefix, suffix, required = false, width } = props;
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  const widthClass = width === undefined ? '' : ` rb-w-${width}`;
  const grouped = prefix !== undefined || suffix !== undefined;
  const input = (
    <input
      className={grouped ? 'rb-input' : `rb-input${widthClass}`}
      id={id}
      name={props.name}
      type={props.type ?? 'text'}
      required={required}
      autoComplete={props.autoComplete}
      inputMode={props.inputMode}
      maxLength={props.maxLength}
      defaultValue={props.defaultValue}
      readOnly={props.readOnly}
      spellCheck={props.spellCheck}
      aria-invalid={error === undefined ? undefined : 'true'}
      aria-describedby={describedBy(hintId, errorId)}
    />
  );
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
      {grouped ? (
        <div className={`rb-input-group${widthClass}`}>
          {prefix === undefined ? null : <span className="rb-input-affix">{prefix}</span>}
          {input}
          {suffix === undefined ? null : <span className="rb-input-affix">{suffix}</span>}
        </div>
      ) : (
        input
      )}
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </div>
  );
}
