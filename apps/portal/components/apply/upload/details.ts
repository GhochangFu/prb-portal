// The details of a document (R1-153): the fields of the form that its key `details` names. Pure.
import type { DraftDocument, DraftView } from '@prb/application/form';
import type { Lang } from '@prb/ui';
import type { FieldConfig } from '../display';

/** The fields of the details of the document that show, in the order of the drive file. */
export function shownDetailsOf(
  view: DraftView,
  document: DraftDocument,
  visible: readonly string[] = view.visibleFields,
): FieldConfig[] {
  return (document.details ?? []).flatMap((id) => {
    const field = visible.includes(id)
      ? view.form.fields.find((item) => item.id === id)
      : undefined;
    return field === undefined ? [] : [field];
  });
}

/** "<document>: <field>" for each required detail of the view with no value. */
export function missingDetailsOf(view: DraftView, lang: Lang): string[] {
  return view.documents.flatMap((document) =>
    shownDetailsOf(view, document)
      .filter((field) => field.required && !Object.hasOwn(view.values, field.id))
      .map((field) => `${document.label[lang]}: ${field.label[lang]}`),
  );
}
