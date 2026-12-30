'use client';
// The row under a document of the document table (R1-153): the caption of the document and its
// details, as inputs on the upload page and as text in a read-only view.
import type { DraftDocument, DraftView } from '@prb/application/form';
import type { Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ShownError } from '../useDraftSave';
import { DetailFields } from './DetailFields';
import { shownDetailsOf } from './details';
import { DetailsList } from './DetailsList';

/** The inputs of the details: the upload page and the edit window. */
export interface DetailInputs {
  /** The fields that show with the typed values. */
  visible: readonly string[];
  errors: readonly ShownError[];
  /** A new number: the inputs mount again with the values of the server. */
  epoch: number;
}

/** The id of the caption: the chooser of the row names it. */
export function captionIdOf(slot: string): string {
  return `rb-doc-caption-${slot}`;
}

export function DetailsRow({
  lang,
  view,
  document,
  editable,
  inputs,
}: {
  lang: Lang;
  view: DraftView;
  document: DraftDocument;
  editable: boolean;
  inputs: DetailInputs | undefined;
}): ReactElement | null {
  const fields = shownDetailsOf(view, document, inputs?.visible);
  // The caption tells how to upload: not in a read-only view, and not for a document that is not
  // needed.
  const caption = editable && document.needed ? document.caption : undefined;
  if (fields.length === 0 && caption === undefined) return null;
  return (
    <tr className="rb-doc-more" data-details={document.slot}>
      <td colSpan={5}>
        {caption === undefined ? null : (
          <p className="rb-hint" id={captionIdOf(document.slot)}>
            {caption[lang]}
          </p>
        )}
        {fields.length === 0 ? null : inputs === undefined ? (
          <DetailsList lang={lang} view={view} document={document} />
        ) : (
          <DetailFields
            key={inputs.epoch}
            lang={lang}
            view={view}
            document={document}
            fields={fields}
            errorOf={(id) => inputs.errors.find((error) => error.fieldId === id)?.message}
          />
        )}
      </td>
    </tr>
  );
}
