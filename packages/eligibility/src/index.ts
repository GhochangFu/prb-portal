export {
  CATEGORY_CODES,
  DOMICILE_CODES,
  EXAM_YEAR_FIELDS,
  GENDER_CODES,
  NO_CLAIM_VALUES,
  PROFILE_FIELDS,
  categoryLabelOf,
  driveValuesOf,
  examYearsOf,
} from './mapping.js';
export type { DriveValues, ExamYearLevel, ExamYears, ProfileFacts } from './mapping.js';
export {
  HORIZONTAL_CODES,
  SERVICE_GROUP_CODES,
  STANDARD_FIELDS,
  postPreferenceFieldOf,
  serviceGroupOf,
} from './standard-fields.js';
export { MAX_RUNS, precheckDrive } from './precheck.js';
export type { PrecheckResult, PrecheckRule } from './precheck.js';
export { canStartOf, orderDrives, windowOf } from './window.js';
export type {
  DriveListItem,
  DriveListResponse,
  DriveRuleItem,
  DriveWindow,
  Overall,
  ProfileSection,
  Reason,
  RuleOutcome,
} from './types.js';
export { MONTHS, TEMPLATES } from './templates.js';
export type { TemplateKey } from './templates.js';
export {
  GENERIC_RULE_TEXT,
  RuleTextError,
  ageRuleText,
  ageValueText,
  dateText,
  ruleText,
  toBengaliDigits,
} from './texts.js';
export type { AreaNames, RuleTextCause } from './texts.js';
export { REQUIRED_SECTIONS, buildDriveItem, missingSectionsOf } from './item.js';
export type { ProfileInput } from './item.js';
export { parseDriveListResponse } from './response.js';
// R1-97: the public facts of the published drives, for a page with no session.
export { publicFeeOf } from './public/fee.js';
export { publicDriveAt, publicDrivesAt, publicFactsOf } from './public/drive.js';
export { timeLeftOf } from './public/time-left.js';
export { NEAR_DAYS, noticesOf } from './public/notices.js';
export { parsePublicAdvertisementsResponse, parsePublicDrivesResponse } from './public/response.js';
// R1-103: the public facts of 1 advertisement.
export { publicAdvertisementAt, publicAdvertisementOf } from './public/advertisement.js';
export type { AdvertisementResult, LeftOutRule } from './public/advertisement.js';
export type {
  NoticeType,
  PublicAdvertisement,
  PublicAdvertisementFacts,
  PublicAdvertisementsResponse,
  PublicAgeRow,
  PublicChoice,
  PublicDocument,
  PublicDrive,
  PublicDriveFacts,
  PublicDrivesResponse,
  PublicEditDates,
  PublicFee,
  PublicFeeRow,
  PublicOfficialPdf,
  PublicNotice,
  PublicWindow,
  TimeLeft,
} from './public/types.js';
