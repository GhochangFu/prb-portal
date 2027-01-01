// The typed columns and `extra_fields` of the application row (R1-16, design §6.3, planner
// decisions P6 and P20). A form field with its own column is not in `extra_fields`; each other
// visible value is in `extra_fields` by its field ID. formValuesOf makes the value map again.
//
// post_preferences: the text value of the post field, then the text value of each next post
// preference field of the form (postPreferenceFieldOf of @prb/eligibility, rank 2, 3, ...) up to
// the first field that is not in the form or has no text value. A preference field after that
// stays in extra_fields. The flags is_msp and is_sports read their yes/no claim field, which also
// stays in extra_fields (the flag cannot tell a hidden field from the answer no). A drive with the 1
// list `horizontal` has no such fields: the list gives is_ex_serviceman, is_home_guard and is_msp
// (R1-164).
import type { CandidateFee } from '@prb/drives';
import {
  HORIZONTAL_CODES,
  PROFILE_FIELDS,
  SERVICE_GROUP_CODES,
  STANDARD_FIELDS,
  postPreferenceFieldOf,
  serviceGroupOf,
} from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import { isDraftValue, ownValue } from './own.js';
import type { DraftValue, DraftValues } from './types.js';

export interface ApplicationColumns {
  /** YYYY-MM-DD. */
  dob: string | null;
  gender: string | null;
  caste: string | null;
  domicileState: string | null;
  post: string | null;
  /** The post, then the next post preferences, in order. null: no post value. */
  postPreferences: string[] | null;
  isExServiceman: boolean;
  isCivicVolunteer: boolean;
  isHomeGuard: boolean;
  isMsp: boolean;
  isSports: boolean;
  /** Rupees with 2 decimals, for example '170.00'. null: the engine gave no fee row (P20). */
  fee: string | null;
  /** Each other value, by field ID, in the field order of the form. */
  extraFields: Record<string, DraftValue>;
}

/** The columns of a text value: dob, gender, caste, domicileState and post. */
type TextColumns = Omit<
  ApplicationColumns,
  | 'postPreferences'
  | 'isExServiceman'
  | 'isCivicVolunteer'
  | 'isHomeGuard'
  | 'isMsp'
  | 'isSports'
  | 'fee'
  | 'extraFields'
>;
type ColumnKey = keyof TextColumns;

/** The columns that hold the form values: the input of formValuesOf. */
export type FormColumns = TextColumns & Pick<ApplicationColumns, 'postPreferences' | 'extraFields'>;

/** The column of each form field that has a typed column. */
function columnsByField(rules: RuleConfig): Map<string, ColumnKey> {
  const fieldOf: Record<ColumnKey, string | undefined> = {
    dob: rules.age?.birthDateField,
    gender: PROFILE_FIELDS.gender,
    caste: PROFILE_FIELDS.category,
    domicileState: PROFILE_FIELDS.domicile,
    post: STANDARD_FIELDS.post,
  };
  const fields = new Set(rules.form.fields.map((field) => field.id));
  const out = new Map<string, ColumnKey>();
  for (const [column, fieldId] of Object.entries(fieldOf) as [ColumnKey, string | undefined][]) {
    if (fieldId !== undefined && fields.has(fieldId) && !out.has(fieldId)) {
      out.set(fieldId, column);
    }
  }
  return out;
}

// The post preference fields from rank 2 that go into post_preferences, after the post value.
function nextPreferences(rules: RuleConfig, values: DraftValues): Map<string, string> {
  const fields = new Set(rules.form.fields.map((field) => field.id));
  const out = new Map<string, string>();
  for (let rank = 2; ; rank += 1) {
    const fieldId = postPreferenceFieldOf(rank);
    const value = ownValue(values, fieldId);
    if (!fields.has(fieldId) || typeof value !== 'string') return out;
    out.set(fieldId, value);
  }
}

/** The typed columns and extra_fields of the visible values of a draft (P6). */
export function applicationColumnsOf(
  rules: RuleConfig,
  effective: DraftValues,
  fee: CandidateFee,
): ApplicationColumns {
  const byField = columnsByField(rules);
  const text: TextColumns = {
    dob: null,
    gender: null,
    caste: null,
    domicileState: null,
    post: null,
  };
  const values = new Map<string, DraftValue>();
  const extraFields: Record<string, DraftValue> = {};
  const post = ownValue(effective, STANDARD_FIELDS.post);
  const preferences =
    byField.has(STANDARD_FIELDS.post) && typeof post === 'string'
      ? nextPreferences(rules, effective)
      : new Map<string, string>();
  for (const field of rules.form.fields) {
    const value = ownValue(effective, field.id);
    if (!isDraftValue(value)) {
      continue;
    }
    values.set(field.id, value);
    const column = byField.get(field.id);
    if (column !== undefined && typeof value === 'string') {
      text[column] = value;
    } else if (!preferences.has(field.id)) {
      // A field ID of a parsed configuration matches ^[a-z][a-z0-9_]*$: never __proto__.
      extraFields[field.id] = value;
    }
  }
  const horizontal = values.get(STANDARD_FIELDS.horizontal);
  const group = serviceGroupOf(values.get(STANDARD_FIELDS.serviceGroup), horizontal);
  return {
    ...text,
    postPreferences: text.post === null ? null : [text.post, ...preferences.values()],
    isExServiceman: group === SERVICE_GROUP_CODES.exServiceman,
    isCivicVolunteer: group === SERVICE_GROUP_CODES.civicVolunteer,
    isHomeGuard: group === SERVICE_GROUP_CODES.homeGuard,
    isMsp:
      values.get(STANDARD_FIELDS.mspClaim) === true || horizontal === HORIZONTAL_CODES.sportsPerson,
    isSports: values.get(STANDARD_FIELDS.sportsClaim) === true,
    fee: 'rowId' in fee ? (fee.online / 100).toFixed(2) : null,
    extraFields,
  };
}

/** The values by field ID again, in the field order of the form. */
export function formValuesOf(rules: RuleConfig, columns: FormColumns): DraftValues {
  const byField = columnsByField(rules);
  // The preferences from rank 2 by field ID (the first one is the post column).
  const preferences = new Map<string, string>();
  (columns.postPreferences ?? []).forEach((value, index) => {
    if (index > 0) preferences.set(postPreferenceFieldOf(index + 1), value);
  });
  const out: DraftValues = {};
  for (const field of rules.form.fields) {
    const column = byField.get(field.id);
    const typed = column === undefined ? null : columns[column];
    const value = typed ?? preferences.get(field.id) ?? ownValue(columns.extraFields, field.id);
    if (isDraftValue(value)) {
      out[field.id] = value;
    }
  }
  return out;
}
