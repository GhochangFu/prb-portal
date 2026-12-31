'use client';
// The inputs of the details of a document (R1-153): the upload page and the edit window. The group
// has the name of the document for a screen reader. Each field has 1 column, so the layout is the same
// for each document (rb-doc-fields).
import type { DraftDocument, DraftView } from '@prb/application/form';
import { FieldGrid, FieldGridItem, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { FieldConfig } from '../display';
import { FieldControl } from '../FieldControl';
import { joinHints, lengthHintOf } from '../hints';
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
    <div className="rb-doc-fields" role="group" aria-label={document.label[lang]}>
      <FieldGrid>
        {fields.map((field) => (
          <FieldGridItem key={field.id}>
            <FieldControl
              lang={lang}
              field={field}
              view={view}
              error={errorOf(field.id)}
              extraHint={joinHints(
                field.id === numberId ? t(lang, 'upload.details.numberHint') : undefined,
                lengthHintOf(lang, field),
              )}
            />
          </FieldGridItem>
        ))}
      </FieldGrid>
    </div>
  );
}
