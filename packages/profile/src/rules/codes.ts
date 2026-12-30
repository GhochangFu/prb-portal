// The field codes, the value lists and the limits of the profile fields.

export type FieldCode =
  | 'required'
  | 'too_long'
  | 'name_invalid'
  | 'name_mixed_script'
  | 'date_of_birth_invalid' // R1-152: the date of birth of the account
  | 'value_not_allowed'
  | 'invalid_character'
  | 'pin_invalid'
  | 'year_out_of_range'
  | 'too_many'
  | 'duplicate'
  | 'not_allowed'
  | 'master_unknown'
  | 'master_inactive'
  | 'master_mismatch'
  | 'confirm_mismatch'
  | 'community_category'
  | 'other_state_ur_only'
  | 'state_locked'
  | 'marks_out_of_range'
  | 'too_many_decimals';

// The path is the key of the field in the body, for example permanent.pinCode or items.1.level.
export interface FieldError {
  path: string;
  code: FieldCode;
}

export type RuleResult<T> = { ok: true; value: T } | { ok: false; fields: FieldError[] };
// The result of a body form. A failure has no detail: the API answers bad_request.
export type FormResult<T> = { ok: true; value: T } | { ok: false };

export const GENDERS = ['male', 'female', 'transgender'] as const;
export const CATEGORIES = ['UR', 'SC', 'ST', 'OBC', 'EWS'] as const;
export const EDUCATION_LEVELS = [
  'madhyamik',
  'higher_secondary',
  'graduation',
  'post_graduation',
  'other',
] as const;
// The religion codes, in the order of the list on the screen. The code is stable text (no legacy
// number). The English names are portal texts.
export const RELIGIONS = [
  'hinduism',
  'islam',
  'christianity',
  'sikhism',
  'jainism',
  'buddhism',
  'jewish',
  'other',
] as const;
export const COMMUNITIES = ['rajbansi', 'garwali', 'gorkha'] as const;
export const MARITAL_STATUSES = ['unmarried', 'married'] as const;
// The category that permits the community rajbansi.
export const RAJBANSI_CATEGORY = 'SC';
export const LANGUAGES = ['bengali', 'nepali'] as const;
export const ABILITIES = ['read_write_speak', 'none'] as const;

export type Gender = (typeof GENDERS)[number];
export type Category = (typeof CATEGORIES)[number];
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export type Language = (typeof LANGUAGES)[number];
export type Ability = (typeof ABILITIES)[number];
export type Religion = (typeof RELIGIONS)[number];
export type Community = (typeof COMMUNITIES)[number];
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];

// The code of a state: its ISO 3166-2:IN code, for example IN-WB.
export const STATE_CODE_PATTERN = /^IN-[A-Z0-9]{2}$/;
// True when the value has the form of a state code (STATE_CODE_PATTERN).
export function isStateCode(value: string): boolean {
  return STATE_CODE_PATTERN.test(value);
}
// The state row of West Bengal. An address with this state uses the district and police station
// masters.
export const WEST_BENGAL_STATE_CODE = 'IN-WB';

// The code of a district, a subdivision, a police station or a commissionerate: text, also a
// numeric ID as text (for example 17 or 017).
export const MASTER_CODE_PATTERN = /^[A-Z0-9]{1,16}$/;
// True when the value has the form of a master code (MASTER_CODE_PATTERN).
export function isMasterCode(value: string): boolean {
  return MASTER_CODE_PATTERN.test(value);
}
export const PIN_CODE_PATTERN = /^[1-9][0-9]{5}$/;
// The maximum lengths in code points, the maximum number of items and the first year.
export const LIMITS = {
  line: 200,
  districtName: 100,
  policeStationName: 100,
  postOffice: 100,
  railwayStation: 100,
  board: 200,
  rollNumber: 30,
  items: 10,
  yearMin: 1950,
  husbandName: 45,
  religionOther: 30,
  grade: 10,
  marksMin: 0,
  marksMax: 100,
  marksDecimals: 2,
} as const;
