// The details of a document as text (R1-153): the preview check and the read-only views. A detail
// with no value shows "Not given". React writes each value as text. No 'use client': a server
// component also uses it.
import type { DraftDocument, DraftView } from '@prb/application/form';
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { displayValue } from '../display';
import { shownDetailsOf } from './details';

export function DetailsList({
  lang,
  view,
  document,
}: {
  lang: Lang;
  view: DraftView;
  document: DraftDocument;
}): ReactElement | null {
  const fields = shownDetailsOf(view, document);
  if (fields.length === 0) return null;
  return (
    <dl className="rb-doc-details">
      {fields.map((field) => {
        const text = displayValue(field, view.values[field.id], lang);
        return (
          <div key={field.id}>
            <dt>{field.label[lang]}</dt>
            <dd>{text === '' ? t(lang, 'profile.notGiven') : text}</dd>
          </div>
        );
      })}
    </dl>
  );
}
