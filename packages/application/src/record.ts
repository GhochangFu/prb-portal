// The typed columns and `extra_fields` of the application row (R1-16, design §6.3, planner
// decisions P6 and P20). A form field with its own column is not in `extra_fields`; each other
// visible value is in `extra_fields` by its field ID. formValuesOf makes the value map again.
import type { CandidateFee } from '@prb/drives';
import { PROFILE_FIELDS, SERVICE_GROUP_CODES, STANDARD_FIELDS } from '@prb/eligibility';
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
  isExServiceman: boolean;
  isCivicVolunteer: boolean;
  isHomeGuard: boolean;
  isMsp: boolean;
  /** Rupees with 2 decimals, for example '170.00'. null: the engine gave no fee row (P20). */
  fee: string | null;
  /** Each other value, by field ID, in the field order of the form. */
  extraFields: Record<string, DraftValue>;
}

/** The columns of a text value: dob, gender, caste, domicileState and post. */
type TextColumns = Omit<
  ApplicationColumns,
  'isExServiceman' | 'isCivicVolunteer' | 'isHomeGuard' | 'isMsp' | 'fee' | 'extraFields'
>;
type ColumnKey = keyof TextColumns;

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
  for (const field of rules.form.fields) {
    const value = ownValue(effective, field.id);
    if (!isDraftValue(value)) {
      continue;
    }
    values.set(field.id, value);
    const column = byField.get(field.id);
    if (column !== undefined && typeof value === 'string') {
      text[column] = value;
    } else {
      // A field ID of a parsed configuration matches ^[a-z][a-z0-9_]*$: never __proto__.
      extraFields[field.id] = value;
    }
  }
  const group = values.get(STANDARD_FIELDS.serviceGroup);
  return {
    ...text,
    isExServiceman: group === SERVICE_GROUP_CODES.exServiceman,
    isCivicVolunteer: group === SERVICE_GROUP_CODES.civicVolunteer,
    isHomeGuard: group === SERVICE_GROUP_CODES.homeGuard,
    isMsp: values.get(STANDARD_FIELDS.mspClaim) === true,
    fee: 'rowId' in fee ? (fee.online / 100).toFixed(2) : null,
    extraFields,
  };
}

/** The values by field ID again, in the field order of the form. */
export function formValuesOf(
  rules: RuleConfig,
  columns: TextColumns & Pick<ApplicationColumns, 'extraFields'>,
): DraftValues {
  const byField = columnsByField(rules);
  const out: DraftValues = {};
  for (const field of rules.form.fields) {
    const column = byField.get(field.id);
    const typed = column === undefined ? null : columns[column];
    const value = typed ?? ownValue(columns.extraFields, field.id);
    if (isDraftValue(value)) {
      out[field.id] = value;
    }
  }
  return out;
}
