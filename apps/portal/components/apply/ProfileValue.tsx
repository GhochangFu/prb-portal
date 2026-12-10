// A value of the profile in the application form (R1-14 lead decision L4, Application-form "From
// your profile. Edit profile"): a read-only field with no name, so the value is never sent.
import type { DraftView } from '@prb/application/form';
import { TextField, t, type Lang } from '@prb/ui';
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
  return (
    <TextField
      id={field.id}
      lang={lang}
      label={field.label[lang]}
      hint={t(lang, 'apply.fromProfile')}
      defaultValue={displayValue(field, view.values[field.id], lang)}
      required={field.required}
      readOnly
    />
  );
}
