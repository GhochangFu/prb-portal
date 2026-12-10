import type { RuleConfig } from '@prb/rules';

/** A value of a field of the draft: the JSON types of the field types. */
export type DraftValue = string | number | boolean;
export type DraftValues = Record<string, DraftValue>;
/** The form part of a configuration: sections, fields and cross-field rules. */
export type FormModel = RuleConfig['form'];
export type SectionState = 'not_started' | 'incomplete' | 'complete';

/** An error of a field. It has no text and never a value of the candidate. */
export interface FieldIssue {
  /** `values.<fieldId>`, or `values` */
  path: string;
  fieldId: string;
  /** A code of @prb/rules, or from_profile, too_large. */
  code: string;
  /** Only the keys min, max, decimals, ruleId. */
  params: Record<string, string | number>;
}

/** The values that come from the profile (lead decision L4). */
export interface ProfileFormValues {
  values: DraftValues;
  fromProfile: string[];
  allowedOptions: Record<string, string[]>;
}
