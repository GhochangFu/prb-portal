// A profile value in the step card (R1-58, revamp §6.2 item 4): a label and a value in a box with a
// dashed border and a lock (R1-96). It is not a form control. The group has the label as its name (aria-labelledby).
// An empty value shows "Not given", not an empty box.
import { type ReactElement, useId } from 'react';
import { BoxSign } from '../form/parts.js';
import type { IconName } from '../primitives/Icon.js';
import { type Lang, t } from '../text/i18n.js';

export interface ReadOnlyFieldProps {
  lang: Lang;
  label: string;
  value?: string | undefined;
  /** The help text of the field (R1-61 TC-R1-61-114): under the value (R1-141); the group is described by it. */
  hint?: string | undefined;
  /** The type of the content, at the left side of the value (R1-96). */
  icon?: IconName | undefined;
}

export function ReadOnlyField({
  lang,
  label,
  value,
  hint,
  icon,
}: ReadOnlyFieldProps): ReactElement {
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
      <span className={empty ? 'rb-rofield-value rb-muted' : 'rb-rofield-value'}>
        {icon === undefined ? null : <BoxSign name={icon} />}
        <span className="rb-rofield-text">{empty ? t(lang, 'profile.notGiven') : value}</span>
        <BoxSign end name="lock" />
      </span>
      {/* After the value (R1-141): the boxes of a row agree, with and without a hint. A space before
          the hint: the text of the group does not run the value into the hint (R1-61 final review). */}
      {hint === undefined ? null : (
        <>
          {' '}
          <p className="rb-hint" id={hintId}>
            {hint}
          </p>
        </>
      )}
    </div>
  );
}
