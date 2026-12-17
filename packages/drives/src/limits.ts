/** Fixed limits of a drive configuration file and of a test candidate file. */
export const DRIVE_LIMITS = {
  configBytes: 1_048_576,
  candidateBytes: 8_388_608,
  jsonDepth: 64,
  nameLength: 200,
  advertisementNoLength: 64,
  maxVersion: 999_999,
  maxEdits: 10,
  candidates: 5_000,
  gapFields: 8,
  gapCombinations: 10_000,
  echoLength: 64,
  notConfigured: 50,
  openPointBytes: 1_048_576,
  openPoints: 999,
  openPointDrives: 20,
  openPointOptions: { min: 2, max: 5 },
  longText: 1_000,
  sourceLength: 200,
  posts: 50,
  horizontalKinds: 20,
  seatCount: 1_000_000,
  previewChecklist: 40,
  declarationItems: 20,
  declarationTextLength: 2000,
  /** R1-76: the largest form title, in code points. */
  formTitleLength: 200,
} as const;

/**
 * The library codes that `templates.applicationPdf` can name (R1-17 L4, planner decision P3).
 * R1-76 adds the legacy layout `application_pdf_legacy`.
 */
export const APPLICATION_PDF_TEMPLATE_CODES = [
  'application_pdf_standard',
  'application_pdf_legacy',
] as const;

/** The template of the application PDF when the drive file names none (R1-17 L4). */
export const DEFAULT_APPLICATION_PDF_TEMPLATE = 'application_pdf_standard';

/** The pattern of a drive code: the pattern of `@prb/db` (R1-02), because it names a database. */
export const DRIVE_CODE_PATTERN = /^[a-z][a-z0-9_]{0,52}$/;
