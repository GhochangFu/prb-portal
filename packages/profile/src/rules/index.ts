// The rules of the profile fields. The portal form and the API use the same rules. No file of this
// folder imports a Node module or a database module: the browser can load them.
export { checkAadhaar } from './aadhaar.js';
export type { AadhaarCheck } from './aadhaar.js';
export {
  ABILITIES,
  CATEGORIES,
  EDUCATION_LEVELS,
  GENDERS,
  LANGUAGES,
  LIMITS,
  MASTER_CODE_PATTERN,
  PIN_CODE_PATTERN,
  STATE_CODE_PATTERN,
  WEST_BENGAL_STATE_CODE,
  isMasterCode,
  isStateCode,
} from './codes.js';
export type {
  Ability,
  Category,
  EducationLevel,
  FieldCode,
  FieldError,
  FormResult,
  Gender,
  Language,
  RuleResult,
} from './codes.js';
export { checkPersonal } from './personal.js';
export type { PersonalValues } from './personal.js';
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
