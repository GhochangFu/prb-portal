// Radios or checkboxes in a fieldset with a legend (design system ChoiceGroup).
import type { ReactElement } from 'react';
import type { Lang } from '../text/i18n.js';
import { describedBy, ErrorMessage, RequiredMark } from './parts.js';

export interface ChoiceGroupProps {
  type: 'radio' | 'checkbox';
  name: string;
  legend: string;
  lang?: Lang | undefined;
  hint?: string | undefined;
  /** The hint is under the control (R1-142): the boxes of a row of the grid stay level. */
  hintBelow?: boolean | undefined;
  error?: string | undefined;
  required?: boolean | undefined;
  /** 2 or 3 short options on one line (Yes / No). */
  inline?: boolean | undefined;
  /** An option with a hint is a card (`rb-choice-card`). */
  options: readonly { value: string; label: string; hint?: string }[];
  /** Default: none. Never pre-select a category, gender or quota. */
  defaultValues?: readonly string[] | undefined;
}

/**
 * The ids are `<name>-hint` and `<name>-error`. The first input has the id `<name>` (the error
 * summary links to it, ux §10 3.3.1); the next inputs are `<name>-2`, `<name>-3` and so on. A required radio group puts `required` on each
 * radio; a required checkbox group shows the star only, because `required` on a checkbox makes
 * that box required.
 */
export function ChoiceGroup(props: ChoiceGroupProps): ReactElement {
  const { type, name, legend, lang = 'en', hint, error, required = false, options } = props;
  const hintId = hint === undefined ? undefined : `${name}-hint`;
  const errorId = error === undefined ? undefined : `${name}-error`;
  const checked = new Set(props.defaultValues ?? []);
  const hintText =
    hint === undefined ? null : (
      <p className="rb-hint" id={hintId}>
        {hint}
      </p>
    );
  const below = props.hintBelow === true;
  return (
    <fieldset className="rb-fieldset" aria-describedby={describedBy(hintId, errorId)}>
      <legend className="rb-legend">
        {legend}
        <RequiredMark required={required} lang={lang} />
      </legend>
      {below ? null : hintText}
      <div className={props.inline === true ? 'rb-choices rb-choices-inline' : 'rb-choices'}>
        {options.map((option, index) => (
          <label
            key={option.value}
            className={option.hint === undefined ? 'rb-choice' : 'rb-choice rb-choice-card'}
          >
            <input
              id={index === 0 ? name : `${name}-${String(index + 1)}`}
              type={type}
              name={name}
              value={option.value}
              required={required && type === 'radio'}
              defaultChecked={checked.has(option.value)}
              aria-invalid={error === undefined ? undefined : 'true'}
            />
            {option.hint === undefined ? (
              <span>{option.label}</span>
            ) : (
              <span className="rb-choice-text">
                {option.label}
                <small>{option.hint}</small>
              </span>
            )}
          </label>
        ))}
      </div>
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
      {below ? hintText : null}
    </fieldset>
  );
}
