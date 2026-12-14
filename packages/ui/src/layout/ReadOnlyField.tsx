// A profile value in the step card (R1-58, revamp §6.2 item 4): a label and a value in a box with a
// dashed border. It is not a form control. The group has the label as its name (aria-labelledby).
// An empty value shows "Not given", not an empty box.
import { type ReactElement, useId } from 'react';
import { type Lang, t } from '../text/i18n.js';

export interface ReadOnlyFieldProps {
  lang: Lang;
  label: string;
  value?: string | undefined;
}

export function ReadOnlyField({ lang, label, value }: ReadOnlyFieldProps): ReactElement {
  const id = useId();
  const empty = value === undefined || value.trim() === '';
  return (
    <div className="rb-rofield" role="group" aria-labelledby={id}>
      <span className="rb-label" id={id}>
        {label}
      </span>
      {empty ? (
        <span className="rb-rofield-value rb-muted">{t(lang, 'profile.notGiven')}</span>
      ) : (
        <span className="rb-rofield-value">{value}</span>
      )}
    </div>
  );
}
