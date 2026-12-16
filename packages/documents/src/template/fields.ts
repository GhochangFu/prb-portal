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

function group(keys: readonly string[]): FieldSpec {
  const fields = Object.fromEntries(keys.map((key) => [key, TEXT]));
  return Object.freeze({ type: 'group', required: true, fields: Object.freeze(fields) });
}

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
