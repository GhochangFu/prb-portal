import { WEST_BENGAL_STATE_CODE } from '@prb/profile/rules';
import type { Category, Gender } from '@prb/profile/rules';
import type { FieldConfig, LocalText, ProfileArea, RuleConfig } from '@prb/rules';

/** R1-152: the levels of the education section that give the year of pass of a drive form. */
export type ExamYearLevel = 'madhyamik' | 'higher_secondary' | 'graduation';

/** R1-152: the year of pass of each level. null: the profile has no such level. */
export type ExamYears = Readonly<Record<ExamYearLevel, number | null>>;

/** The 6 profile values that the rules of a drive can read. No other profile value comes in. */
export interface ProfileFacts {
  /** YYYY-MM-DD, from the account. */
  dateOfBirth: string;
  /** A value of GENDERS. */
  gender: string;
  /** A value of CATEGORIES. */
  category: string;
  /** For example IN-WB. */
  permanentStateCode: string;
  /** R1-87: the master code of the district of the permanent address. null: an address in another
   *  state, or no code. */
  permanentDistrictCode: string | null;
  /** R1-87: the master code of the subdivision of the police station of the permanent address.
   *  null as above. Never the code of the police station. */
  permanentSubdivisionCode: string | null;
  /** R1-152: only the form of a draft reads it (never the check before the start). Absent for a
   *  submitted application: the stored year applies. */
  examYears?: ExamYears;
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

/** R1-152: the year fields of the drive forms, and the profile level of each. */
export const EXAM_YEAR_FIELDS: Readonly<Record<string, ExamYearLevel>> = {
  class_x_year: 'madhyamik',
  hs_year: 'higher_secondary',
  graduation_year: 'graduation',
};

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

/**
 * R1-87 (planner decision P2): the value of an area field of the drive for the profile. false for
 * an address in another state (the masters have only West Bengal codes); true when the district
 * or the subdivision of the profile is in its list; undefined (no value: the engine gives
 * unknown) when a list that is not empty meets a null code of the profile; else false.
 */
function areaValueOf(profile: ProfileFacts, area: ProfileArea): boolean | undefined {
  if (profile.permanentStateCode !== WEST_BENGAL_STATE_CODE) {
    return false;
  }
  const district = profile.permanentDistrictCode;
  const subdivision = profile.permanentSubdivisionCode;
  if (
    (district !== null && area.districts.includes(district)) ||
    (subdivision !== null && area.subdivisions.includes(subdivision))
  ) {
    return true;
  }
  if (
    (area.districts.length > 0 && district === null) ||
    (area.subdivisions.length > 0 && subdivision === null)
  ) {
    return undefined;
  }
  return false;
}

/** The profile category that sets the yes/no field `ews`. */
const EWS_CATEGORY: Category = 'EWS';

/** The field configuration with the ID, or undefined. */
export function fieldOf(rules: RuleConfig, id: string): FieldConfig | undefined {
  return rules.form.fields.find((field) => field.id === id);
}

/**
 * R1-152: each year field of the drive with the year of the profile, or null when the profile has
 * no such level. A field that is not a number stays an answer. undefined: the facts have no years,
 * or the drive has no year field.
 */
export function examYearsOf(
  profile: ProfileFacts,
  rules: RuleConfig,
): Record<string, number | null> | undefined {
  const { examYears } = profile;
  if (examYears === undefined) {
    return undefined;
  }
  const years = Object.entries(EXAM_YEAR_FIELDS)
    .filter(([id]) => fieldOf(rules, id)?.type === 'number')
    .map(([id, level]): [string, number | null] => [id, examYears[level]]);
  return years.length === 0 ? undefined : Object.fromEntries(years);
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
 * R1-95: the text of the profile category EWS on an advertisement: `apply.categoryEws` of @prb/ui,
 * as in the application form (R1-93). A test of the portal compares the 2.
 */
export const EWS_LABEL: LocalText = { en: 'EWS', bn: 'ইডব্লিউএস' };

/**
 * The label of the single category option of the drive for the profile category. EWS shows as EWS
 * and not as the option of the drive (G or E; R1-95): the drive values do not change. null when no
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
  if (category === EWS_CATEGORY) {
    return { ...EWS_LABEL };
  }
  const option = field.options.find((entry) => entry.code === codes[0]);
  return option === undefined ? null : { en: option.label.en, bn: option.label.bn };
}

/**
 * The value sets of a profile for the rules of a drive: 1 set, or 1 set for each category code
 * (OBC). A key is in a set only when the drive has the field with the right type and, for a
 * pick-list, the option code. A profile value that is not in GENDERS or CATEGORIES gives no key.
 * Key order: the birth date field, gender, category, domicile_state, ews, the keys of
 * NO_CLAIM_VALUES, then the area fields of `rules.profileAreas` in their order (R1-87; only a
 * yes_no field of the form). Never throws.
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
  for (const area of rules.profileAreas ?? []) {
    const value = areaValueOf(profile, area);
    if (value !== undefined && isYesNo(fieldOf(rules, area.field))) {
      tail[area.field] = value;
    }
  }
  const codes = categoryCodes(rules, profile.category);
  if (codes.length === 0) {
    return [{ ...head, ...tail }];
  }
  return codes.map((code) => ({ ...head, [PROFILE_FIELDS.category]: code, ...tail }));
}
