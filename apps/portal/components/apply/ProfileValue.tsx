// A value of the profile in the application form (R1-14 lead decision L4; R1-59 layout A): a
// read-only field of @prb/ui with the label and the value, not a form control, so the value is
// never sent. The candidate does not answer it here, so it has no mark (no "*" and no
// "(optional)"). The wrapper has the field ID, so a link of the error summary can move the focus
// to it.
import type { DraftView } from '@prb/application/form';
import { ReadOnlyField, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { profileValueText, type FieldConfig } from './display';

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
    <div id={field.id} tabIndex={-1}>
      <ReadOnlyField
        lang={lang}
        label={field.label[lang]}
        icon={field.type === 'date' ? 'calendar' : undefined}
        value={profileValueText(field, view, lang)}
        hint={field.help?.[lang]}
      />
    </div>
  );
}
