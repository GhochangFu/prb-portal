'use client';
// The inputs of the details of a document (R1-153): the upload page and the edit window. The group
// has the name of the document for a screen reader.
import type { DraftDocument, DraftView } from '@prb/application/form';
import { FieldGrid, FieldGridItem, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { FieldConfig } from '../display';
import { FieldControl } from '../FieldControl';
import { spanOf } from '../span';
import { numberDetailOf } from './details';

export function DetailFields({
  lang,
  view,
  document,
  fields,
  errorOf,
}: {
  lang: Lang;
  view: DraftView;
  document: DraftDocument;
  fields: readonly FieldConfig[];
  errorOf: (fieldId: string) => string | undefined;
}): ReactElement {
  const numberId = numberDetailOf(view, document);
  return (
    <div role="group" aria-label={document.label[lang]}>
      <FieldGrid>
        {fields.map((field) => (
          <FieldGridItem key={field.id} span={spanOf(field, view)}>
            <FieldControl
              lang={lang}
              field={field}
              view={view}
              error={errorOf(field.id)}
              extraHint={field.id === numberId ? t(lang, 'upload.details.numberHint') : undefined}
            />
          </FieldGridItem>
        ))}
      </FieldGrid>
    </div>
  );
}
