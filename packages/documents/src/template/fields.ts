// The fixed field list of each kind of template (design §12.2 rule 2). A template can use only
// these names. The list has no identity number, no password and no secret.
import type { TemplateKind } from './types.js';

export interface FieldSpec {
  type: 'text' | 'image' | 'list' | 'group';
  required: boolean;
  /** The fields of an item of a list, or the keys of a group. */
  fields?: Readonly<Record<string, FieldSpec>>;
}

const TEXT: FieldSpec = Object.freeze({ type: 'text', required: true });
const OPTIONAL_TEXT: FieldSpec = Object.freeze({ type: 'text', required: false });
const IMAGE: FieldSpec = Object.freeze({ type: 'image', required: true });

function list(fields: Record<string, FieldSpec>): FieldSpec {
  return Object.freeze({ type: 'list', required: true, fields: Object.freeze(fields) });
}

/** A list that a model can leave out: no value renders nothing. */
function optionalList(fields: Record<string, FieldSpec>): FieldSpec {
  return Object.freeze({ type: 'list', required: false, fields: Object.freeze(fields) });
}

function group(keys: readonly string[]): FieldSpec {
  const fields = Object.fromEntries(keys.map((key) => [key, TEXT]));
  return Object.freeze({ type: 'group', required: true, fields: Object.freeze(fields) });
}

const DOCUMENT_ROW = {
  number: TEXT,
  name: TEXT,
  document_no: TEXT,
  issue_date: TEXT,
  authority: TEXT,
};

const APPLICATION_PDF_FIELDS: Readonly<Record<string, FieldSpec>> = Object.freeze({
  application_no: TEXT,
  drive_name: TEXT,
  advertisement_no: TEXT,
  name: TEXT,
  father_name: OPTIONAL_TEXT,
  mother_name: OPTIONAL_TEXT,
  submitted_on: TEXT,
  place: TEXT,
  photo: IMAGE,
  signature: IMAGE,
  sections: list({ title: TEXT, rows: list({ label: TEXT, value: TEXT }) }),
  declarations: list({ text: TEXT }),
  label: group([
    'title',
    'application_no',
    'advertisement_no',
    'submitted_on',
    'name',
    'father_name',
    'mother_name',
    'photo',
    'signature',
    'declaration',
    'place',
  ]),
  // R1-76: the fields of the template application_pdf_legacy (the model of legacy/model.ts). The
  // standard template uses none of them. A look class (fit_page_1, cls, mark) is a value of a
  // fixed set of the model, never a value of a candidate.
  form_title: TEXT,
  post: TEXT,
  checksum: TEXT,
  gender_text: TEXT,
  category_text: TEXT,
  ews_text: TEXT,
  date_of_birth: TEXT,
  service_years: TEXT,
  service_months: TEXT,
  service_days: TEXT,
  submitted_at: TEXT,
  fit_page_1: TEXT,
  fit_page_2: TEXT,
  marital_status: OPTIONAL_TEXT,
  husband_name: OPTIONAL_TEXT,
  service_text: OPTIONAL_TEXT,
  msp_text: OPTIONAL_TEXT,
  msp_area: OPTIONAL_TEXT,
  msp_discipline: OPTIONAL_TEXT,
  msp_from: OPTIONAL_TEXT,
  msp_to: OPTIONAL_TEXT,
  mobile: OPTIONAL_TEXT,
  email: OPTIONAL_TEXT,
  class_x_pass: OPTIONAL_TEXT,
  exempted_text: OPTIONAL_TEXT,
  nco_registration_no: OPTIONAL_TEXT,
  languages_text: OPTIONAL_TEXT,
  community: OPTIONAL_TEXT,
  religion: OPTIONAL_TEXT,
  employed_text: OPTIONAL_TEXT,
  organisation: OPTIONAL_TEXT,
  criminal_text: OPTIONAL_TEXT,
  fee_application: OPTIONAL_TEXT,
  fee_bank: OPTIONAL_TEXT,
  fee_processing: OPTIONAL_TEXT,
  fee_total: OPTIONAL_TEXT,
  watermark_tiles: list({ text: TEXT }),
  barcode_page_1: list({ cls: TEXT }),
  barcode_page_2: list({ cls: TEXT }),
  addresses: list({
    title: TEXT,
    line: OPTIONAL_TEXT,
    post_office: OPTIONAL_TEXT,
    police_station: OPTIONAL_TEXT,
    district: OPTIONAL_TEXT,
    pin: OPTIONAL_TEXT,
    state: OPTIONAL_TEXT,
    railway_station: OPTIONAL_TEXT,
  }),
  education_rows: list({
    examination: TEXT,
    year: OPTIONAL_TEXT,
    board: OPTIONAL_TEXT,
    marks: TEXT,
  }),
  legacy_declarations: list({ number: TEXT, text: TEXT, mark: TEXT }),
  // R1-22, owner answer Q13 (b) of 2026-12-18: the line of a PDF made after an edit (version 2 of
  // each template). 1 item after an edit; no value for the PDF of the submit (edit_no 0).
  edited: optionalList({ text: TEXT }),
  // R1-88: the lines that the drive file chooses (the model of legacyLinesDocumentModelOf). Only
  // version 3 of application_pdf_legacy uses the list.
  // R1-142: the community of the drive beside the category (version 7 of application_pdf_legacy).
  community_rows: optionalList({ text: TEXT }),
  // R1-151: the 4 fee lines (versions 8 and 9 of application_pdf_legacy). 1 item for an application
  // that has a fee; no value for the payment state `not_required`.
  fee_block: optionalList({
    application: OPTIONAL_TEXT,
    bank: OPTIONAL_TEXT,
    processing: OPTIONAL_TEXT,
    total: OPTIONAL_TEXT,
  }),
  pdf_lines: list({ label: TEXT, value: OPTIONAL_TEXT }),
  // R1-153: the table of the uploaded documents (version 10 of application_pdf_legacy: a part on
  // each page; version 3 of application_pdf_standard: 1 table with its heads).
  documents_page_1: optionalList({ title: TEXT, rows: list(DOCUMENT_ROW) }),
  documents_page_2: optionalList({ title: TEXT, rows: list(DOCUMENT_ROW) }),
  documents: optionalList({
    title: TEXT,
    head_number: TEXT,
    head_name: TEXT,
    head_document_no: TEXT,
    head_issue_date: TEXT,
    head_authority: TEXT,
    rows: list(DOCUMENT_ROW),
  }),
});

export const DOCUMENT_FIELDS: Readonly<Record<TemplateKind, Readonly<Record<string, FieldSpec>>>> =
  Object.freeze({ application_pdf: APPLICATION_PDF_FIELDS });

/** The spec of a name of a field list, or undefined. Own keys only (no `__proto__`). */
export function fieldOf(
  fields: Readonly<Record<string, FieldSpec>> | undefined,
  name: string,
): FieldSpec | undefined {
  return fields !== undefined && Object.hasOwn(fields, name) ? fields[name] : undefined;
}
