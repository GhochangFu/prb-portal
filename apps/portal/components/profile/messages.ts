// The text keys of the profile screens: the names of the values of the closed lists, and the
// error text of each pair of field and code that the rules of @prb/profile/rules can give.
import type {
  Ability,
  Category,
  Community,
  EducationLevel,
  Gender,
  Language,
  MaritalStatus,
  Religion,
} from '@prb/profile/rules';
import type { MessageKey } from '@prb/ui';
import { OTHER_STATE_CATEGORY } from '@prb/profile/rules';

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

export const MARITAL_STATUS_KEYS: Readonly<Record<MaritalStatus, MessageKey>> = {
  unmarried: 'profile.maritalStatus.unmarried',
  married: 'profile.maritalStatus.married',
};

// The names of the religions and the communities are the same in en and bn until the translation
// review: the Bengali page marks them with lang="en".
export const RELIGION_KEYS: Readonly<Record<Religion, MessageKey>> = {
  hinduism: 'profile.religion.hinduism',
  islam: 'profile.religion.islam',
  christianity: 'profile.religion.christianity',
  sikhism: 'profile.religion.sikhism',
  jainism: 'profile.religion.jainism',
  buddhism: 'profile.religion.buddhism',
  jewish: 'profile.religion.jewish',
  other: 'profile.religion.other',
};

export const COMMUNITY_KEYS: Readonly<Record<Community, MessageKey>> = {
  rajbansi: 'profile.community.rajbansi',
  garwali: 'profile.community.garwali',
  gorkha: 'profile.community.gorkha',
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
  'profile.error.category.other_state_ur_only',
  'profile.error.maritalStatus.required',
  'profile.error.maritalStatus.value_not_allowed',
  'profile.error.husbandName.required',
  'profile.error.husbandName.too_long',
  'profile.error.husbandName.name_invalid',
  'profile.error.husbandName.name_mixed_script',
  'profile.error.husbandName.not_allowed',
  'profile.error.religion.value_not_allowed',
  'profile.error.religionOther.required',
  'profile.error.religionOther.too_long',
  'profile.error.religionOther.invalid_character',
  'profile.error.religionOther.not_allowed',
  'profile.error.community.value_not_allowed',
  'profile.error.community.community_category',
  'profile.error.obcCommunity.required',
  'profile.error.obcCommunity.value_not_allowed',
  'profile.error.obcCommunity.not_allowed',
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
  'profile.error.marks.required',
  'profile.error.marks.marks_out_of_range',
  'profile.error.marks.too_many_decimals',
  'profile.error.grade.required',
  'profile.error.grade.too_long',
  'profile.error.grade.invalid_character',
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
  'profile.error.confirmPermanentStateCode.required',
  'profile.error.confirmPermanentStateCode.confirm_mismatch',
  // R1-93 (owner answer Q7 b): the state of permanent residence of the personal details, and the
  // lock of the state in the address.
  'profile.error.permanentStateCode.required',
  'profile.error.permanentStateCode.master_unknown',
  'profile.error.permanentStateCode.master_inactive',
  'profile.error.permanentStateCode.state_locked',
  'profile.error.stateCode.state_locked',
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
  // R1-93: the address save set the category UR (an address in another state).
  ['addressCategoryUr', 'profile.saved.addressCategoryUr'],
  ['education', 'profile.saved.education'],
  ['languages', 'profile.saved.languages'],
  ['aadhaar', 'profile.saved.aadhaar'],
  ['aadhaarRemoved', 'profile.saved.aadhaarRemoved'],
]);

/**
 * R1-93: the ?saved= value of an address save. before: the stored category before the save; after:
 * the category of the server answer (owner answer Q9 b). A category that the save changed to UR
 * gives 'addressCategoryUr' (an address in another state); else 'address'.
 */
export function addressSavedAs(before: string | null, after: string | null | undefined): string {
  return after === OTHER_STATE_CATEGORY && before !== null && before !== OTHER_STATE_CATEGORY
    ? 'addressCategoryUr'
    : 'address';
}

/**
 * The key of the status text of a ?saved= value. A value that is not in the list (for example
 * `constructor`) gives undefined: the page then shows no status message.
 */
export function savedKey(saved: string | undefined): MessageKey | undefined {
  return saved === undefined ? undefined : SAVED_KEYS.get(saved);
}
