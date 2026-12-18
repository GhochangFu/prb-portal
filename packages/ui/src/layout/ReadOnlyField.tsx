// A profile value in the step card (R1-58, revamp §6.2 item 4): a label and a value in a box with a
// dashed border. It is not a form control. The group has the label as its name (aria-labelledby).
// An empty value shows "Not given", not an empty box.
import { type ReactElement, useId } from 'react';
import { type Lang, t } from '../text/i18n.js';

export interface ReadOnlyFieldProps {
  lang: Lang;
  label: string;
  value?: string | undefined;
  /** The help text of the field (R1-61 TC-R1-61-114): under the label; the group is described by it. */
  hint?: string | undefined;
}

export function ReadOnlyField({ lang, label, value, hint }: ReadOnlyFieldProps): ReactElement {
  const id = useId();
  const hintId = `${id}-hint`;
  const empty = value === undefined || value.trim() === '';
  return (
    <div
      className="rb-rofield"
      role="group"
      aria-labelledby={id}
      aria-describedby={hint === undefined ? undefined : hintId}
    >
      <span className="rb-label" id={id}>
        {label}
      </span>
      {/* A space before the hint: the text of the group does not run the label into the hint
          (R1-61 final review; the profile form of R1-78 shows the name hint here). */}
      {hint === undefined ? null : (
        <>
          {' '}
          <p className="rb-hint" id={hintId}>
            {hint}
          </p>
        </>
      )}
      {empty ? (
        <span className="rb-rofield-value rb-muted">{t(lang, 'profile.notGiven')}</span>
      ) : (
        <span className="rb-rofield-value">{value}</span>
      )}
    </div>
  );
}
