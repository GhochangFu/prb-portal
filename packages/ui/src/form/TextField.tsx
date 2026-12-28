// A single-line text input with its label, hint and error (design system TextField). R1-96 adds the
// optional icon of the content, the states "correct" and "locked", and the show-password button. A
// field that uses none of them has the same markup as before.
import type { ReactElement } from 'react';
import { Icon, type IconName } from '../primitives/Icon.js';
import type { Lang } from '../text/i18n.js';
import { BoxSign, describedBy, ErrorMessage, RequiredMark, SuccessMessage } from './parts.js';
import { PasswordInput } from './PasswordInput.js';

export interface TextFieldProps {
  id: string;
  label: string;
  lang?: Lang | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  prefix?: string | undefined;
  suffix?: string | undefined;
  required?: boolean | undefined;
  /**
   * 1 of this field and 1 or more others is needed: no mark, because neither `*` nor `(optional)`
   * is true (R1-141). Give `describedBy` with the text that says it.
   */
  oneOf?: boolean | undefined;
  width?: 'xs' | 'sm' | 'md' | undefined;
  name?: string | undefined;
  type?: 'text' | 'email' | 'tel' | 'password' | undefined;
  autoComplete?: string | undefined;
  inputMode?: 'numeric' | 'decimal' | 'text' | 'email' | 'tel' | undefined;
  maxLength?: number | undefined;
  defaultValue?: string | undefined;
  readOnly?: boolean | undefined;
  spellCheck?: boolean | undefined;
  /** The language of the content of the box, when it is not the language of the page ("bn"). */
  inputLang?: string | undefined;
  /** The type of the content, at the left side of the box (decoration: the label names the box). */
  icon?: IconName | undefined;
  /**
   * The state "correct" and its text. Only for a value that the server or a field rule confirmed.
   * An error of the same field wins. If the value can be confirmed later, give the prop from the start
   * (`success={undefined}`): then the box keeps the typed value.
   */
  success?: string | undefined;
  /** Only for `type="password"`: a button that shows and hides the password. */
  showPassword?: boolean | undefined;
  /** The ID of 1 more element that describes the box, for example a rule below it (R1-97). */
  describedBy?: string | undefined;
}

/** Order: label, hint, input, error. The error is directly under the input that it is about. */
export function TextField(props: TextFieldProps): ReactElement {
  const { id, label, lang = 'en', hint, error, prefix, suffix, required = false, width } = props;
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  const widthClass = width === undefined ? '' : ` rb-w-${width}`;
  const grouped = prefix !== undefined || suffix !== undefined;
  const correct = error === undefined && props.success !== undefined;
  const successId = correct ? `${id}-success` : undefined;
  const withButton = props.showPassword === true && props.type === 'password';
  // `readOnly` or `success` in the props, also with no value: the box stays the same element (and
  // keeps its typed value) when it becomes locked or correct.
  const decorated =
    props.icon !== undefined || 'success' in props || props.readOnly !== undefined || withButton;
  const box = {
    className: grouped || decorated ? 'rb-input' : `rb-input${widthClass}`,
    id,
    name: props.name,
    required,
    autoComplete: props.autoComplete,
    inputMode: props.inputMode,
    maxLength: props.maxLength,
    defaultValue: props.defaultValue,
    readOnly: props.readOnly,
    lang: props.inputLang,
    'aria-invalid': error === undefined ? undefined : ('true' as const),
    'aria-describedby': describedBy(hintId, props.describedBy, errorId, successId),
  };
  const input = withButton ? (
    <PasswordInput lang={lang} box={box} />
  ) : (
    <input {...box} type={props.type ?? 'text'} spellCheck={props.spellCheck} />
  );
  const markName = props.readOnly === true ? 'lock' : correct ? 'check' : undefined;
  // A suffix has the place of the sign at the end.
  const mark =
    markName === undefined || suffix !== undefined ? null : <BoxSign end name={markName} />;
  const signClasses = [
    props.icon === undefined || grouped ? '' : ' rb-ctl-lead',
    mark === null ? '' : ' rb-ctl-trail',
    withButton ? ' rb-ctl-button' : '',
  ].join('');
  const fieldState = error !== undefined ? ' rb-field-error' : correct ? ' rb-field-ok' : '';
  return (
    <div className={`rb-field${fieldState}`}>
      <label className="rb-label" htmlFor={id}>
        {label}
        <RequiredMark required={required} oneOf={props.oneOf} lang={lang} />
      </label>
      {hint === undefined ? null : (
        <p className="rb-hint" id={hintId}>
          {hint}
        </p>
      )}
      {grouped ? (
        <div className={`rb-input-group${signClasses}${widthClass}`}>
          {prefix === undefined && props.icon === undefined ? null : (
            <span className="rb-input-affix">
              {props.icon === undefined ? null : <Icon name={props.icon} />}
              {prefix}
            </span>
          )}
          {input}
          {mark}
          {suffix === undefined ? null : <span className="rb-input-affix">{suffix}</span>}
        </div>
      ) : decorated ? (
        <div className={`rb-ctl${signClasses}${widthClass}`}>
          {props.icon === undefined ? null : <BoxSign name={props.icon} />}
          {input}
          {mark}
        </div>
      ) : (
        input
      )}
      {correct ? <SuccessMessage id={`${id}-success`}>{props.success ?? ''}</SuccessMessage> : null}
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </div>
  );
}
