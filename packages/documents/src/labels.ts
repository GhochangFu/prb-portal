// The label texts of the application PDF: the texts of @prb/ui, so the PDF and the portal use the
// same words (R1-17 planner decision P2).
import { t, type Lang, type MessageKey } from '@prb/ui/text';

/** The keys of the group `label` of DOCUMENT_FIELDS.application_pdf and their i18n keys. */
const LABEL_KEYS: Readonly<Record<string, MessageKey>> = {
  title: 'pdf.form.title',
  application_no: 'submitted.number',
  advertisement_no: 'pdf.form.advertisementNo',
  submitted_on: 'pdf.form.submittedOn',
  name: 'profile.field.name',
  father_name: 'profile.field.fatherName',
  mother_name: 'profile.field.motherName',
  photo: 'pdf.form.photo',
  signature: 'pdf.form.signature',
  declaration: 'preview.declaration.title',
  place: 'preview.place',
};

/** The 11 keys of DOCUMENT_FIELDS.application_pdf.label, from the texts of @prb/ui. */
export function labelsOf(language: Lang): Readonly<Record<string, string>> {
  return Object.freeze(
    Object.fromEntries(Object.entries(LABEL_KEYS).map(([name, key]) => [name, t(language, key)])),
  );
}
