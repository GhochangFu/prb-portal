// 3 short number fields for a date that the candidate knows (design system DateOfBirth).
// Never a calendar picker for a date of birth.
import type { ReactElement } from 'react';
import { t, type Lang, type MessageKey } from '../text/i18n.js';
import { BoxSign, describedBy, ErrorMessage, RequiredMark } from './parts.js';

type Part = 'day' | 'month' | 'year';

export interface DateOfBirthProps {
  id: string;
  legend: string;
  lang?: Lang | undefined;
  /** The inputs are `<name>-day`, `<name>-month` and `<name>-year`. */
  name?: string | undefined;
  /** A hint under the legend (the help text of a field); the fieldset is described by it. */
  hint?: string | undefined;
  /** "Your age on 1 January 2027: 23 years 4 months 18 days". */
  ageText?: string | undefined;
  error?: string | undefined;
  /** The part that is wrong. With an error and no part, the 3 parts are wrong. */
  invalidPart?: Part | undefined;
  required?: boolean | undefined;
  defaultValue?: { day: string; month: string; year: string } | undefined;
  /**
   * `bday` (the default): the parts have the tokens bday-day, bday-month and bday-year. `off`: a
   * date that is not a birth date (WCAG 1.3.5), with no bday token.
   */
  autoComplete?: 'bday' | 'off' | undefined;
  /**
   * The 3 boxes are locked, with 1 lock at the end of the year (R1-96). Give `false` for a date
   * that can become locked: its boxes then stay the same elements and keep their values.
   */
  readOnly?: boolean | undefined;
  /** The calendar at the left side of the first box (R1-96). */
  icon?: boolean | undefined;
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
  const { id, legend, lang = 'en', name, hint, ageText, error, invalidPart } = props;
  const required = props.required ?? false;
  const birthDate = (props.autoComplete ?? 'bday') === 'bday';
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  return (
    <fieldset className="rb-fieldset" aria-describedby={describedBy(hintId, errorId)}>
      <legend className="rb-legend">
        {legend}
        <RequiredMark required={required} lang={lang} />
      </legend>
      {hint === undefined ? null : (
        <p className="rb-hint" id={hintId}>
          {hint}
        </p>
      )}
      <div className="rb-dob">
        {PARTS.map(({ part, key, autoComplete, width, maxLength }) => {
          const invalid =
            error !== undefined && (invalidPart === undefined || invalidPart === part);
          const withIcon = props.icon === true && part === 'day';
          // The lock is in the year, the widest box.
          const withLock = props.readOnly !== undefined && part === 'year';
          const wrapped = withIcon || withLock;
          const locked = withLock && props.readOnly === true;
          const input = (
            <input
              className={wrapped ? 'rb-input' : `rb-input ${width}`}
              id={`${id}-${part}`}
              name={name === undefined ? undefined : `${name}-${part}`}
              type="text"
              inputMode="numeric"
              autoComplete={birthDate ? autoComplete : 'off'}
              maxLength={maxLength}
              required={required}
              defaultValue={props.defaultValue?.[part]}
              readOnly={props.readOnly}
              aria-invalid={invalid ? 'true' : undefined}
            />
          );
          return (
            <div className="rb-field" key={part}>
              <label className="rb-label" htmlFor={`${id}-${part}`}>
                {t(lang, key)}
              </label>
              {wrapped ? (
                <div
                  className={`rb-ctl${withIcon ? ' rb-ctl-lead' : ''}${locked ? ' rb-ctl-trail' : ''} ${width}`}
                >
                  {withIcon ? <BoxSign name="calendar" /> : null}
                  {input}
                  {locked ? <BoxSign end name="lock" /> : null}
                </div>
              ) : (
                input
              )}
            </div>
          );
        })}
      </div>
      {ageText === undefined ? null : <p className="rb-age">{ageText}</p>}
      {error === undefined ? null : <ErrorMessage id={errorId}>{error}</ErrorMessage>}
    </fieldset>
  );
}
