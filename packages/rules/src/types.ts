/** JSON data: the only kind of value that the engine accepts. */
export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject {
  [key: string]: Json;
}

/** An error of a check. It has no message text. */
export interface RuleError {
  path: string;
  code: string;
  params: Record<string, unknown>;
}

/** A text in English and in Bengali. */
export interface LocalText {
  en: string;
  bn: string;
}

export type CompareOp = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte';

/** A condition: a leaf on 1 field, or a group of conditions. */
export type Condition =
  | {
      op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte';
      field: string;
      value: string | number | boolean;
    }
  | { op: 'in' | 'not_in'; field: string; values: string[] }
  | { op: 'is_true' | 'is_set'; field: string }
  | { op: 'all' | 'any'; of: Condition[] }
  | { op: 'not'; of: Condition };

export interface SectionConfig {
  id: string;
  title: LocalText;
}

export interface OptionConfig {
  code: string;
  label: LocalText;
  /**
   * R1-93: the option codes of the field that `limitBy` of the pick_list names, for which this
   * option is allowed. Absent: the option is open to each value. The form hides a not allowed
   * option; the engine refuses it (`option_not_allowed`).
   */
  allowedFor?: string[];
}

interface FieldBase {
  id: string;
  section: string;
  label: LocalText;
  help?: LocalText;
  required: boolean;
  showIf?: Condition;
}

export type FieldConfig =
  | (FieldBase & { type: 'text'; maxLength: number; format?: string })
  | (FieldBase & { type: 'number'; min: number; max: number; decimals: number })
  | (FieldBase & {
      type: 'pick_list';
      options: OptionConfig[];
      /** R1-93: the id of the pick_list whose value limits the options (with `allowedFor`). */
      limitBy?: string;
    })
  | (FieldBase & {
      type: 'date';
      /** R1-153: true: the date is not after the day that the caller of the engine gives. */
      notFuture?: boolean;
    })
  | (FieldBase & { type: 'yes_no' });

export interface CrossFieldRule {
  id: string;
  left: string;
  op: CompareOp;
  right: string;
  offset?: number;
}

export interface EligibilityRule {
  id: string;
  kind: 'condition';
  when?: Condition;
  check: Condition;
}

export interface ServiceLength {
  years: number;
  months: number;
  days: number;
}

export interface ServiceFields {
  years: string;
  months: string;
  days: string;
}

export interface AgeBand {
  id: string;
  when?: Condition;
  minYears: number;
  maxYears: number;
  minService?: ServiceLength;
  minAgeAfterService?: number;
  serviceFields?: ServiceFields;
}

export interface FeeRow {
  id: string;
  when?: Condition;
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

/** R1-169: a text of a document for some candidates. */
export interface DocumentNote {
  when: Condition;
  text: LocalText;
}

export interface DocumentConfig {
  id: string;
  label: LocalText;
  /** R1-153: a text below the label on the upload page. */
  caption?: LocalText;
  /** R1-169: a second text that shows only when the answers meet `when`. */
  note?: DocumentNote;
  requiredIf?: Condition;
  /** 1 to 2 entries of `UPLOAD_LIMITS.documentTypes`, no repeat. */
  contentTypes?: string[];
  /** An integer from 1 to 2048. */
  minKb?: number;
  /** An integer from 1 to 2048, not below `minKb`. */
  maxKb?: number;
  /**
   * R1-153: the ids of the text and date fields that the candidate types for this document. All
   * detail fields are in 1 section of the form, and this section has no other field.
   */
  details?: string[];
}

/** A list of master codes whose result fills a yes/no field from the permanent address (R1-87). */
export interface ProfileArea {
  /** The ID of a yes_no field of `form.fields`. */
  field: string;
  /** District codes of the masters. No repeat. */
  districts: string[];
  /** Subdivision codes of the masters. No repeat. */
  subdivisions: string[];
}

export interface RuleConfig {
  schemaVersion: 1;
  version: string;
  form: {
    sections: SectionConfig[];
    fields: FieldConfig[];
    crossFieldRules: CrossFieldRule[];
  };
  eligibility: { rules: EligibilityRule[] };
  age?: { birthDateField: string; referenceDate: string; bands: AgeBand[] };
  fee: { rows: FeeRow[] };
  documents: DocumentConfig[];
  /** Optional. A file with no key has no area (R1-87). */
  profileAreas?: ProfileArea[];
}

export type ParseResult = { ok: true; config: RuleConfig } | { ok: false; errors: RuleError[] };

/** The private mark that `parseRuleConfig` puts on a configuration (not enumerable). */
export const CONFIG_MARK: unique symbol = Symbol('rules.config');

export type Outcome = 'meets' | 'does_not_meet' | 'unknown';

/** The result of 1 rule. It has the value of the candidate and the limits of the rule. */
export interface RuleResult {
  ruleId: string;
  /** Only for the rule `age`. */
  bandId?: string | null;
  outcome: Outcome;
  /** Only for the rule `age` when no band applies. */
  reason?: 'no_band';
  value: unknown;
  limits: Record<string, unknown> | null;
}

export interface EligibilityResult {
  overall: 'eligible' | 'not_eligible' | 'unknown';
  rules: RuleResult[];
}

/** The result of the fee. It has the amounts in paise, or a code when no fee applies. */
export type FeeResult =
  | {
      ok: true;
      rowId: string;
      applicationFee: number;
      processingCharge: number;
      channels: { channel: string; charge: number; total: number }[];
    }
  | {
      ok: false;
      code: 'no_fee_rule' | 'missing_value' | 'invalid_config';
      params: Record<string, unknown>;
    };

/** The result of `evaluateApplication`. */
export interface ApplicationResult {
  configVersion: string | null;
  valuesUsed: Record<string, string | number | boolean>;
  visibleFields: string[];
  requiredFields: string[];
  fieldErrors: RuleError[];
  eligibility: EligibilityResult;
  fee: FeeResult;
  requiredDocuments: string[];
}
