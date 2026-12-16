import { WEST_BENGAL_STATE_CODE } from '@prb/profile/rules';
import type { Category, Gender } from '@prb/profile/rules';
import type { FieldConfig, LocalText, RuleConfig } from '@prb/rules';

/** The 4 profile values that the rules of a drive can read. No other profile value comes in. */
export interface ProfileFacts {
  /** YYYY-MM-DD, from the account. */
  dateOfBirth: string;
  /** A value of GENDERS. */
  gender: string;
  /** A value of CATEGORIES. */
  category: string;
  /** For example IN-WB. */
  permanentStateCode: string;
}

/** The values of 1 engine run, by field ID. */
export type DriveValues = Record<string, string | boolean>;

/** The field IDs of the drive forms that get a profile value. */
export const PROFILE_FIELDS = {
  gender: 'gender',
  category: 'category',
  domicile: 'domicile_state',
  ews: 'ews',
} as const;

export const GENDER_CODES: Readonly<Record<Gender, string>> = {
  male: 'M',
  female: 'F',
  transgender: 'T',
};

/**
 * The option codes of each profile category: a list of code sets in the order of preference. The
 * first set with 1 or more codes in the option list of the drive applies. Each of its codes that
 * the drive has gives 1 value set. EWS: E, else G (with `ews` true).
 *
 * OBC, owner decision Q3 (2026-12-10): OBC-A and OBC-B were only for past drives; from the current
 * drive on, there is 1 category OBC, with the same age range, fee and other criteria. So OBC is the
 * single OBC option O of the drive. Only a past drive with A and B and no O checks OBC as A and as
 * B. The profile has no OBC sub-category.
 */
export const CATEGORY_CODES: Readonly<Record<Category, readonly (readonly string[])[]>> = {
  UR: [['G']],
  SC: [['C']],
  ST: [['T']],
  OBC: [['O'], ['A', 'B']],
  EWS: [['E'], ['G']],
};

/** The option codes of the state of domicile (Q4). */
export const DOMICILE_CODES = { westBengal: '36', otherState: '10' } as const;

/** The "no claim" value of each claim field (Q2 point 1). */
export const NO_CLAIM_VALUES: Readonly<Record<string, string | false>> = {
  service_group: 'N',
  nco: false,
  msp: false,
  departmental: false,
};

/** The profile category that sets the yes/no field `ews`. */
const EWS_CATEGORY: Category = 'EWS';

/** The field configuration with the ID, or undefined. */
export function fieldOf(rules: RuleConfig, id: string): FieldConfig | undefined {
  return rules.form.fields.find((field) => field.id === id);
}

/** True for a pick-list field that has the option code. */
export function hasOption(field: FieldConfig | undefined, code: string): boolean {
  return field?.type === 'pick_list' && field.options.some((option) => option.code === code);
}

function isYesNo(field: FieldConfig | undefined): boolean {
  return field?.type === 'yes_no';
}

function ownValue<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** The category codes of the drive for the profile category: [] when no set applies. */
function categoryCodes(rules: RuleConfig, category: string): string[] {
  const field = fieldOf(rules, PROFILE_FIELDS.category);
  const sets = ownValue<readonly (readonly string[])[]>(CATEGORY_CODES, category) ?? [];
  for (const set of sets) {
    const codes = set.filter((code) => hasOption(field, code));
    if (codes.length > 0) {
      return codes;
    }
  }
  return [];
}

/**
 * The label of the single category option of the drive for the profile category. null when no
 * code or 2 or more codes apply. A category that is not in CATEGORY_CODES gives null. Never throws.
 */
export function categoryLabelOf(rules: RuleConfig, category: string): LocalText | null {
  const codes = categoryCodes(rules, category);
  if (codes.length !== 1) {
    return null;
  }
  const field = fieldOf(rules, PROFILE_FIELDS.category);
  if (field?.type !== 'pick_list') {
    return null;
  }
  const option = field.options.find((entry) => entry.code === codes[0]);
  return option === undefined ? null : { en: option.label.en, bn: option.label.bn };
}

/**
 * The value sets of a profile for the rules of a drive: 1 set, or 1 set for each category code
 * (OBC). A key is in a set only when the drive has the field with the right type and, for a
 * pick-list, the option code. A profile value that is not in GENDERS or CATEGORIES gives no key.
 * Key order: the birth date field, gender, category, domicile_state, ews, then the keys of
 * NO_CLAIM_VALUES. Never throws.
 */
export function driveValuesOf(profile: ProfileFacts, rules: RuleConfig): DriveValues[] {
  const head: DriveValues = {};
  const tail: DriveValues = {};
  const age = rules.age;
  if (age !== undefined && fieldOf(rules, age.birthDateField)?.type === 'date') {
    head[age.birthDateField] = profile.dateOfBirth;
  }
  const gender = ownValue<string>(GENDER_CODES, profile.gender);
  if (gender !== undefined && hasOption(fieldOf(rules, PROFILE_FIELDS.gender), gender)) {
    head[PROFILE_FIELDS.gender] = gender;
  }
  const domicile =
    profile.permanentStateCode === WEST_BENGAL_STATE_CODE
      ? DOMICILE_CODES.westBengal
      : DOMICILE_CODES.otherState;
  if (hasOption(fieldOf(rules, PROFILE_FIELDS.domicile), domicile)) {
    tail[PROFILE_FIELDS.domicile] = domicile;
  }
  if (isYesNo(fieldOf(rules, PROFILE_FIELDS.ews))) {
    tail[PROFILE_FIELDS.ews] = profile.category === EWS_CATEGORY;
  }
  for (const [id, value] of Object.entries(NO_CLAIM_VALUES)) {
    const field = fieldOf(rules, id);
    if (value === false ? isYesNo(field) : hasOption(field, value)) {
      tail[id] = value;
    }
  }
  const codes = categoryCodes(rules, profile.category);
  if (codes.length === 0) {
    return [{ ...head, ...tail }];
  }
  return codes.map((code) => ({ ...head, [PROFILE_FIELDS.category]: code, ...tail }));
}
