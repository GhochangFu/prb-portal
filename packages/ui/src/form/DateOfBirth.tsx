// 3 short number fields for a date that the candidate knows (design system DateOfBirth).
// Never a calendar picker for a date of birth.
import type { ReactElement } from 'react';
import { t, type Lang, type MessageKey } from '../text/i18n.js';
import { ErrorMessage, RequiredMark } from './parts.js';

type Part = 'day' | 'month' | 'year';

export interface DateOfBirthProps {
  id: string;
  legend: string;
  lang?: Lang | undefined;
  /** The inputs are `<name>-day`, `<name>-month` and `<name>-year`. */
  name?: string | undefined;
  /** "Your age on 1 January 2027: 23 years 4 months 18 days". */
  ageText?: string | undefined;
  error?: string | undefined;
  /** The part that is wrong. With an error and no part, the 3 parts are wrong. */
  invalidPart?: Part | undefined;
  required?: boolean | undefined;
  defaultValue?: { day: string; month: string; year: string } | undefined;
}

const PARTS: readonly {
  part: Part;
  key: MessageKey;
  autoComplete: string;
  width: string;
  maxLength: number;
}[] = [
  { part: 'day', key: 'field.day', autoComplete: 'bday-day', width: 'rb-w-xs', maxLength: 2 },
  { part: 'month', key: 'field.month', autoComplete: 'bday-month', width: 'rb-w-xs', maxLength: 2 },
  { part: 'year', key: 'field.year', autoComplete: 'bday-year', width: 'rb-w-sm', maxLength: 4 },
];

/** One error for the whole date, under the 3 fields; only the wrong part has `aria-invalid`. */
export function DateOfBirth(props: DateOfBirthProps): ReactElement {
  const { id, legend, lang = 'en', name, ageText, error, invalidPart, required = false } = props;
  const errorId = error === undefined ? undefined : `${id}-error`;
  return (
    <fieldset className="rb-fieldset" aria-describedby={errorId}>
      <legend className="rb-legend">
        {legend}
        <RequiredMark required={required} lang={lang} />
      </legend>
      <div className="rb-dob">
        {PARTS.map(({ part, key, autoComplete, width, maxLength }) => {
          const invalid =
            error !== undefined && (invalidPart === undefined || invalidPart === part);
          return (
            <div className="rb-field" key={part}>
              <label className="rb-label" htmlFor={`${id}-${part}`}>
                {t(lang, key)}
              </label>
              <input
                className={`rb-input ${width}`}
                id={`${id}-${part}`}
                name={name === undefined ? undefined : `${name}-${part}`}
                type="text"
                inputMode="numeric"
                autoComplete={autoComplete}
                maxLength={maxLength}
                required={required}
                defaultValue={props.defaultValue?.[part]}
                aria-invalid={invalid ? 'true' : undefined}
              />
            </div>
          );
        })}
      </div>
      {ageText === undefined ? null : <p className="rb-age">{ageText}</p>}
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </fieldset>
  );
}
