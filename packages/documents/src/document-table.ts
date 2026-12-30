// R1-153 (owner decision of 2026-12-30): the rows of the table "Documents submitted" of the
// application PDF. The drive file names the details of a document; the table is the only place of
// the PDF that prints them. No detail goes into a log line.
import { detailColumnsOf, type DraftView } from '@prb/application';
import type { DocumentTableRow } from '@prb/drives';
import { t, toBengaliDigits, type Lang } from '@prb/ui/text';

/** The text of a part that the document does not have. */
const NO_VALUE = '-';

/** The table with its texts, for the standard form (a type: a template takes it as a record). */
export type DocumentTable = {
  title: string;
  head_number: string;
  head_name: string;
  head_document_no: string;
  head_issue_date: string;
  head_authority: string;
  rows: DocumentTableRow[];
};

/**
 * 1 row for each document that the answers need and that has a checked file, in the order of the
 * drive file. `uploaded`: the slots of the checked files. An issue date is `dd/mm/yyyy`.
 */
export function documentRowsOf(
  view: DraftView,
  uploaded: readonly string[],
  language: Lang,
): DocumentTableRow[] {
  const digits = (text: string) => (language === 'bn' ? toBengaliDigits(text) : text);
  const files = new Set(uploaded);
  const visible = new Set(view.visibleFields);
  const fields = new Map(view.form.fields.map((field) => [field.id, field]));
  const textOf = (field: { id: string } | undefined): string => {
    const value = field !== undefined && visible.has(field.id) ? view.values[field.id] : undefined;
    return typeof value === 'string' && value !== '' ? value : NO_VALUE;
  };
  return view.documents
    .filter((document) => document.needed && files.has(document.slot))
    .map((document, index) => {
      const details = (document.details ?? []).flatMap((id) => fields.get(id) ?? []);
      const { number, date, authority } = detailColumnsOf(details);
      return {
        number: digits(String(index + 1)),
        name: document.label[language],
        document_no: textOf(number),
        issue_date: digits(textOf(date).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1')),
        authority: textOf(authority),
      };
    });
}

/** The table of the standard form, or nothing when no document is uploaded. */
export function documentTableOf(
  view: DraftView,
  uploaded: readonly string[],
  language: Lang,
): DocumentTable[] {
  const rows = documentRowsOf(view, uploaded, language);
  if (rows.length === 0) return [];
  return [
    {
      title: t(language, 'pdf.documents.title'),
      head_number: t(language, 'pdf.documents.serial'),
      head_name: t(language, 'pdf.documents.name'),
      head_document_no: t(language, 'pdf.documents.number'),
      head_issue_date: t(language, 'pdf.documents.date'),
      head_authority: t(language, 'pdf.documents.authority'),
      rows,
    },
  ];
}
