// The stored answers of sections as text, with no field and no save (R1-14): after the last date
// of the drive (TC-R1-14-62 (b)). Only the visible fields show; React writes each value as text.
import type { DraftView } from '@prb/application/form';
import { ReviewList, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { displayValue } from './display';

export function ReadOnlyAnswers({
  lang,
  view,
  sections,
  omit = [],
}: {
  lang: Lang;
  view: DraftView;
  /** The IDs of the sections, in the order of the page. */
  sections: readonly string[];
  /** The field IDs that do not show (R1-22: the inputs of the edit); a section with no row goes. */
  omit?: readonly string[];
}): ReactElement {
  const visible = new Set(view.visibleFields);
  const notGiven = t(lang, 'profile.notGiven');
  return (
    <div className="rb-stack-panels">
      {view.form.sections
        .filter((section) => sections.includes(section.id))
        .map((section) => ({
          section,
          fields: view.form.fields.filter(
            (field) =>
              field.section === section.id && visible.has(field.id) && !omit.includes(field.id),
          ),
        }))
        .filter(({ fields }) => omit.length === 0 || fields.length > 0)
        .map(({ section, fields }) => (
          <ReviewList
            key={section.id}
            lang={lang}
            locked
            title={section.title[lang]}
            rows={fields.map((field) => {
              const text = displayValue(field, view.values[field.id], lang);
              return { label: field.label[lang], value: text === '' ? notGiven : text };
            })}
          />
        ))}
    </div>
  );
}
