// The document model of an application: the texts of the PDF, made from the view of the submitted
// application (R1-17). The value rules are copies of displayValue (apps/portal/components/apply/
// display.ts) and of declarationTextOf (declarationText.ts), because a package cannot import a
// file of the portal (planner decision P15).
import { createHash } from 'node:crypto';
import { detailsSectionOf } from '@prb/application';
import type { DeclarationItemView, DeclarationView, DraftView, FormModel } from '@prb/application';
import { canonicalJson, type JsonValue } from '@prb/audit';
import {
  formatDate,
  formatDateTime,
  t,
  toBengaliDigits,
  type Lang,
  type MessageKey,
} from '@prb/ui/text';
import { documentTableOf, type DocumentTable } from './document-table.js';
import { labelsOf } from './labels.js';
import type {
  LegacyApplicationDocumentModel,
  LegacyLinesApplicationDocumentModel,
} from './legacy/model.js';

export interface ApplicationDocumentModel {
  application_no: string;
  drive_name: string;
  advertisement_no: string;
  name: string;
  father_name: string;
  mother_name: string;
  submitted_on: string;
  place: string;
  sections: { title: string; rows: { label: string; value: string }[] }[];
  declarations: { text: string }[];
  label: Record<string, string>;
  /**
   * R1-22, owner answer Q13 (b): 1 item (`pdf.form.editedOn` with the date of the edit) in a PDF
   * made after an edit; absent in the PDF of the submit, so its model and digest do not change.
   */
  edited?: { text: string }[];
  /** R1-153: the table of the uploaded documents, for a drive version with details. */
  documents?: DocumentTable[];
}

/** R1-153: the text of the draft PDF for the number and the time of the submit. */
export const DRAFT_TEXT = 'DRAFT';

type FieldConfig = FormModel['fields'][number];

/** The text of a stored value (the rule of displayValue of the portal). */
function valueText(field: FieldConfig, value: unknown, language: Lang): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return '';
  }
  switch (field.type) {
    case 'pick_list': {
      const option = field.options.find((item) => item.code === value);
      return option === undefined ? String(value) : option.label[language];
    }
    case 'yes_no':
      if (typeof value === 'boolean') return t(language, value ? 'apply.yes' : 'apply.no');
      return String(value);
    case 'date':
      try {
        return typeof value === 'string' ? formatDate(value, language) : String(value);
      } catch {
        return String(value);
      }
    case 'number':
      return language === 'bn' ? toBengaliDigits(String(value)) : String(value);
    case 'text':
      return String(value);
  }
}

/** The portal texts of the default declaration sets, by set and item ID. */
const SET_KEYS: Readonly<Record<string, Readonly<Record<string, MessageKey>>>> = {
  constable2024: {
    a: 'declaration.constable2024.a',
    b: 'declaration.constable2024.b',
    c: 'declaration.constable2024.c',
    d: 'declaration.constable2024.d',
    e: 'declaration.constable2024.e',
  },
  si2024: {
    a: 'declaration.si2024.a',
    b: 'declaration.si2024.b',
    c: 'declaration.si2024.c',
    d: 'declaration.si2024.d',
    e: 'declaration.si2024.e',
    f: 'declaration.si2024.f',
  },
  // R1-61 P13: item d of a v2 set has a choiceField; its texts are d.yes, d.no and d.none.
  constable2024_v2: {
    a: 'declaration.constable2024_v2.a',
    b: 'declaration.constable2024_v2.b',
    c: 'declaration.constable2024_v2.c',
    e: 'declaration.constable2024_v2.e',
  },
  si2024_v2: {
    a: 'declaration.si2024_v2.a',
    b: 'declaration.si2024_v2.b',
    c: 'declaration.si2024_v2.c',
    e: 'declaration.si2024_v2.e',
    f: 'declaration.si2024_v2.f',
  },
};

/**
 * The text of a declaration item (the rule of declarationTextOf of the portal), or ''. An item
 * with a choiceField (R1-61 P13) has the text .yes for the answer true, .no for false and .none for
 * no answer.
 */
export function declarationText(
  language: Lang,
  declaration: DeclarationView,
  item: DeclarationItemView,
  values: DraftView['values'],
): string {
  if (item.text !== null) return item.text[language];
  if (item.choiceField !== null) {
    const answer = values[item.choiceField];
    const suffix = answer === true ? 'yes' : answer === false ? 'no' : 'none';
    return t(language, `declaration.${declaration.set}.${item.id}.${suffix}` as MessageKey);
  }
  const keys = Object.hasOwn(SET_KEYS, declaration.set) ? SET_KEYS[declaration.set] : undefined;
  const key = keys !== undefined && Object.hasOwn(keys, item.id) ? keys[item.id] : undefined;
  return key === undefined ? '' : t(language, key);
}

/**
 * The view must have the state 'submitted'. Throws Error('view_not_submitted'). `editedAt`
 * (R1-22 Q13 (b)): the time of the edit of the PDF; the date is the calendar date in Asia/Kolkata
 * (formatDate of @prb/ui, as the other dates of the PDF). `draft` (R1-153): the draft PDF before the
 * submit prints DRAFT_TEXT for the number and the time, and each other value stays the same.
 */
export function documentModelOf(
  view: DraftView,
  language: Lang,
  options: {
    editedAt?: Date | undefined;
    draft?: boolean | undefined;
    /** R1-153: the slots of the checked files; absent for a template with no table. */
    uploaded?: readonly string[] | undefined;
  } = {},
): ApplicationDocumentModel {
  if (
    view.state !== 'submitted' ||
    view.applicationNo === null ||
    view.submittedAt === null ||
    view.place === null
  ) {
    throw new Error('view_not_submitted');
  }
  const visible = new Set(view.visibleFields);
  const notGiven = t(language, 'profile.notGiven');
  // R1-153: only the table of the documents prints the certificate details.
  const details = detailsSectionOf(view);
  const shown = view.form.sections.filter((section) => section.id !== details);
  const sections = shown.map((section) => ({
    title: section.title[language],
    rows: view.form.fields
      .filter((field) => field.section === section.id && visible.has(field.id))
      .map((field) => {
        const text = valueText(field, view.values[field.id], language);
        return { label: field.label[language], value: text === '' ? notGiven : text };
      }),
  }));
  const declarations = view.declaration.items
    .map((item) => ({ text: declarationText(language, view.declaration, item, view.values) }))
    .filter((item) => item.text !== '');
  return {
    application_no: options.draft === true ? DRAFT_TEXT : view.applicationNo,
    drive_name: view.names[language],
    advertisement_no: view.advertisementNo,
    name: view.applicant.name,
    father_name: view.applicant.fatherName ?? '',
    mother_name: view.applicant.motherName ?? '',
    submitted_on: options.draft === true ? DRAFT_TEXT : formatDateTime(view.submittedAt, language),
    place: view.place,
    sections,
    declarations,
    label: { ...labelsOf(language) },
    ...(options.uploaded === undefined
      ? {}
      : { documents: documentTableOf(view, options.uploaded, language) }),
    ...(options.editedAt === undefined
      ? {}
      : {
          edited: [
            {
              text: t(language, 'pdf.form.editedOn', {
                date: formatDate(options.editedAt, language),
              }),
            },
          ],
        }),
  };
}

/**
 * SHA-256 hex of canonicalJson (of @prb/audit) of the input (P9). R1-22 P18: an edit number above
 * 0 is a part of the source, so each edit gets a new PDF (also an edit back to old values); with
 * no edit number or 0 the digest is the digest of an application with no edit.
 */
export function sourceDigestOf(input: {
  model:
    ApplicationDocumentModel | LegacyApplicationDocumentModel | LegacyLinesApplicationDocumentModel;
  images: { photo: string; signature: string };
  template: { code: string; version: number };
  language: Lang;
  editNo?: number;
}): string {
  // A copy of the model as a JSON object (the interface has no index signature).
  const model: { [key: string]: JsonValue } = { ...input.model, label: { ...input.model.label } };
  const source: { [key: string]: JsonValue } = {
    model,
    images: { photo: input.images.photo, signature: input.images.signature },
    template: { code: input.template.code, version: input.template.version },
    language: input.language,
  };
  if (input.editNo !== undefined && input.editNo > 0) source.editNo = input.editNo;
  return createHash('sha256').update(canonicalJson(source), 'utf8').digest('hex');
}
