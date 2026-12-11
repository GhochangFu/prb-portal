// A value of the profile in the application form (R1-14 lead decision L4, Application-form "From
// your profile. Edit profile"): a read-only field with no name, so the value is never sent. The
// candidate does not answer it here, so it is not required and has no mark (no "*" and no
// "(optional)"); the markup is the markup of TextField of @prb/ui.
import type { DraftView } from '@prb/application/form';
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { displayValue, type FieldConfig } from './display';

export function ProfileValue({
  lang,
  field,
  view,
}: {
  lang: Lang;
  field: FieldConfig;
  view: DraftView;
}): ReactElement {
  const hintId = `${field.id}-hint`;
  return (
    <div className="rb-field">
      <label className="rb-label" htmlFor={field.id}>
        {field.label[lang]}
      </label>
      <p className="rb-hint" id={hintId}>
        {t(lang, 'apply.fromProfile')}
      </p>
      <input
        className="rb-input"
        id={field.id}
        type="text"
        defaultValue={displayValue(field, view.values[field.id], lang)}
        readOnly
        aria-describedby={hintId}
      />
    </div>
  );
}
