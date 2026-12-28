// The rules of the profile fields. The portal form and the API use the same rules. No file of this
// folder imports a Node module or a database module: the browser can load them.
export { checkAadhaar } from './aadhaar.js';
export type { AadhaarCheck } from './aadhaar.js';
export {
  ABILITIES,
  CATEGORIES,
  COMMUNITIES,
  EDUCATION_LEVELS,
  GENDERS,
  LANGUAGES,
  LIMITS,
  MARITAL_STATUSES,
  MASTER_CODE_PATTERN,
  PIN_CODE_PATTERN,
  RAJBANSI_CATEGORY,
  RELIGIONS,
  STATE_CODE_PATTERN,
  WEST_BENGAL_STATE_CODE,
  isMasterCode,
  isStateCode,
} from './codes.js';
export type {
  Ability,
  Category,
  Community,
  EducationLevel,
  FieldCode,
  FieldError,
  FormResult,
  Gender,
  Language,
  MaritalStatus,
  Religion,
  RuleResult,
} from './codes.js';
export {
  OBC_CATEGORY,
  OBC_COMMUNITIES,
  isObcCommunity,
  obcCommunityName,
} from './obc-communities.js';
export type { ObcCommunity } from './obc-communities.js';
export { checkPersonal } from './personal.js';
export type { PersonalContext, PersonalInput, PersonalValues } from './personal.js';
export {
  OTHER_STATE_CATEGORY,
  categoryAfterAddress,
  checkResidenceState,
  checkStateCategory,
  isOtherState,
  lockedStateOf,
} from './state-category.js';
export type { StoredState } from './state-category.js';
export { checkAddress } from './address.js';
export type { AddressInput, AddressSection, AddressValues } from './address.js';
export { checkEducation, highestEducationLevel, istYearOf } from './education.js';
export type { EducationItem } from './education.js';
export { checkLanguages } from './languages.js';
export type { LanguageItem } from './languages.js';
export {
  parseAadhaarForm,
  parseAddressForm,
  parseEducationForm,
  parseLanguagesForm,
  parsePersonalForm,
} from './forms.js';
