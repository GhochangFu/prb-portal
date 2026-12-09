// The text keys of the profile screens: the names of the values of the closed lists, and the
// error text of each pair of field and code that the rules of @prb/profile/rules can give.
import type { Ability, Category, EducationLevel, Gender, Language } from '@prb/profile/rules';
import type { MessageKey } from '@prb/ui';

export const GENDER_KEYS: Readonly<Record<Gender, MessageKey>> = {
  male: 'profile.gender.male',
  female: 'profile.gender.female',
  transgender: 'profile.gender.transgender',
};

export const CATEGORY_KEYS: Readonly<Record<Category, MessageKey>> = {
  UR: 'profile.category.UR',
  SC: 'profile.category.SC',
  ST: 'profile.category.ST',
  OBC: 'profile.category.OBC',
  EWS: 'profile.category.EWS',
};

export const LEVEL_KEYS: Readonly<Record<EducationLevel, MessageKey>> = {
  madhyamik: 'profile.education.level.madhyamik',
  higher_secondary: 'profile.education.level.higher_secondary',
  graduation: 'profile.education.level.graduation',
  post_graduation: 'profile.education.level.post_graduation',
  other: 'profile.education.level.other',
};

export const LANGUAGE_KEYS: Readonly<Record<Language, MessageKey>> = {
  bengali: 'profile.language.bengali',
  nepali: 'profile.language.nepali',
};

export const ABILITY_KEYS: Readonly<Record<Ability, MessageKey>> = {
  read_write_speak: 'profile.ability.read_write_speak',
  none: 'profile.ability.none',
};

// The keys profile.error.<field>.<code>. The field is the last part of the path (without the
// prefix of the address and the item number). The path `items` of a list has the field
// <section>Items.
const ERROR_KEYS: readonly MessageKey[] = [
  'profile.error.fatherName.required',
  'profile.error.fatherName.too_long',
  'profile.error.fatherName.name_invalid',
  'profile.error.fatherName.name_mixed_script',
  'profile.error.motherName.required',
  'profile.error.motherName.too_long',
  'profile.error.motherName.name_invalid',
  'profile.error.motherName.name_mixed_script',
  'profile.error.gender.required',
  'profile.error.gender.value_not_allowed',
  'profile.error.category.required',
  'profile.error.category.value_not_allowed',
  'profile.error.educationItems.too_many',
  'profile.error.level.required',
  'profile.error.level.value_not_allowed',
  'profile.error.level.duplicate',
  'profile.error.board.required',
  'profile.error.board.too_long',
  'profile.error.board.invalid_character',
  'profile.error.year.year_out_of_range',
  'profile.error.rollNumber.required',
  'profile.error.rollNumber.too_long',
  'profile.error.rollNumber.invalid_character',
  'profile.error.languagesItems.too_many',
  'profile.error.language.required',
  'profile.error.language.value_not_allowed',
  'profile.error.language.duplicate',
  'profile.error.ability.required',
  'profile.error.ability.value_not_allowed',
  'profile.error.line.required',
  'profile.error.line.too_long',
  'profile.error.line.invalid_character',
  'profile.error.stateCode.required',
  'profile.error.stateCode.master_unknown',
  'profile.error.stateCode.master_inactive',
  'profile.error.districtCode.required',
  'profile.error.districtCode.master_unknown',
  'profile.error.districtCode.master_inactive',
  'profile.error.districtCode.not_allowed',
  'profile.error.districtName.required',
  'profile.error.districtName.too_long',
  'profile.error.districtName.invalid_character',
  'profile.error.districtName.not_allowed',
  'profile.error.policeStationCode.required',
  'profile.error.policeStationCode.master_unknown',
  'profile.error.policeStationCode.master_inactive',
  'profile.error.policeStationCode.master_mismatch',
  'profile.error.policeStationCode.not_allowed',
  'profile.error.policeStationName.required',
  'profile.error.policeStationName.too_long',
  'profile.error.policeStationName.invalid_character',
  'profile.error.policeStationName.not_allowed',
  'profile.error.postOffice.required',
  'profile.error.postOffice.too_long',
  'profile.error.postOffice.invalid_character',
  'profile.error.pinCode.required',
  'profile.error.pinCode.pin_invalid',
  'profile.error.railwayStation.required',
  'profile.error.railwayStation.too_long',
  'profile.error.railwayStation.invalid_character',
  'profile.error.aadhaar.invalid',
];

/** The text key of a field error. An unknown pair gives the key 'profile.error.generic'. */
export function errorKey(section: string, path: string, code: string): MessageKey {
  const field = path === 'items' ? `${section}Items` : (path.split('.').at(-1) ?? '');
  const wanted = `profile.error.${field}.${code}`;
  return ERROR_KEYS.find((key) => key === wanted) ?? 'profile.error.generic';
}

// The status text after a save (?saved=<value>). The value is the section of the save, or
// aadhaarRemoved after the removal of the Aadhaar number.
const SAVED_KEYS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['personal', 'profile.saved.personal'],
  ['address', 'profile.saved.address'],
  ['education', 'profile.saved.education'],
  ['languages', 'profile.saved.languages'],
  ['aadhaar', 'profile.saved.aadhaar'],
  ['aadhaarRemoved', 'profile.saved.aadhaarRemoved'],
]);

/**
 * The key of the status text of a ?saved= value. A value that is not in the list (for example
 * `constructor`) gives undefined: the page then shows no status message.
 */
export function savedKey(saved: string | undefined): MessageKey | undefined {
  return saved === undefined ? undefined : SAVED_KEYS.get(saved);
}
