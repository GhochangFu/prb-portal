import type { Outcome, RuleConfig, RuleError } from '@prb/rules';
import type { Json } from './json.js';

/** R1-22: 1 permitted category change of an edit (legacy `MST_CategoryAllowedEdit`). */
export interface CategoryChange {
  from: string;
  to: readonly string[];
}

/** The edit window of a drive. The date-times as written (IST) and as UTC instants. */
export interface EditWindowFacts {
  opensAt: string;
  closesAt: string;
  /** UTC, for example 2024-03-31T18:30:00.000Z. */
  opensAtInstant: string;
  closesAtInstant: string;
  maxEdits: number;
  /** R1-22: the form fields that an edit can change, in the order of the file. `[]`: no field. */
  fields: readonly string[];
  /** R1-22: the permitted category changes. Deny by default: a change not in the list is refused. */
  categoryChanges: readonly CategoryChange[];
}

/** R1-22: the state of the edit window at a time. `none`: no window or no editable field. */
export type EditWindowState = 'none' | 'not_open' | 'open' | 'closed';

/** The file limits of a photo or a signature. */
export interface ImageUploadRule {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
  widthPx: number;
  heightPx: number;
}

/** The file limits of a document. */
export interface DocumentUploadRule {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
}

/** The file limits of a drive: the photo, the signature and the default of a document. */
export interface UploadFacts {
  photo: ImageUploadRule;
  signature: ImageUploadRule;
  documents: DocumentUploadRule;
}

/** R1-88: an examination row of the legacy application PDF. */
export type PdfExamination = 'madhyamik' | 'higher_secondary' | 'graduation' | 'post_graduation';

/** R1-88: 1 line of the legacy application PDF. */
export interface PdfLineFacts {
  field: string;
  /** `bn` is optional (owner answer OQ-4 (b) of #119); the legacy layout prints `en` only. */
  label: { en: string; bn?: string };
  /** The rule for a field that `showIf` hides. */
  hidden: 'not_applicable' | 'omit';
}

/** R1-88: the lines and the examination rows of the legacy application PDF, in their order. */
export interface PdfFacts {
  lines: PdfLineFacts[];
  examinations: PdfExamination[];
}

/** The facts of a drive configuration (all keys of the file except `rules`). */
export interface DriveFacts {
  formatVersion: 1;
  driveCode: string;
  version: number;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  opensAtInstant: string;
  closesAtInstant: string;
  editWindow: EditWindowFacts | null;
  ageReferenceDate: string;
  esahaj: { enabled: boolean; chargePaise: number };
  uploads: UploadFacts;
  /** The posts of the drive. `null`: the file has no `posts`. */
  posts: PostFacts[] | null;
  /** The seat matrix of the advertisement. `null`: the file has no `seatMatrix`. */
  seatMatrix: SeatMatrixFacts | null;
  /** The boxes of the preview checklist, in order. `null`: the file has no `previewChecklist`. */
  previewChecklist: string[] | null;
  /** `null`: the file has no `declaration`. */
  declaration: DeclarationFacts | null;
  /** R1-17: the templates that the drive file names. Absent: the file has no `templates`. */
  templates?: { applicationPdf?: string };
  /** R1-76: the title of the legacy application form. Absent: the file has no `formTitle`. */
  formTitle?: { en: string };
  /** R1-88: the lines of the legacy application PDF. Absent: the file has no `pdf`. */
  pdf?: PdfFacts;
}

/** 1 item of the declaration of a drive. */
export interface DeclarationItemFacts {
  id: string;
  en: string;
  bn: string;
}

/** The declaration of a drive. */
export interface DeclarationFacts {
  items: DeclarationItemFacts[];
}

/** A vertical category of the seat matrix (design §8.5). `OBC`: the single form (R1-89). */
export type VerticalCategory = 'UR' | 'SC' | 'ST' | 'OBC' | 'OBC-A' | 'OBC-B' | 'EWS';

/** R1-89: the OBC form of a seat matrix. `single`: `OBC`. `split`: `OBC-A` and `OBC-B`. */
export type ObcForm = 'single' | 'split';

/**
 * 1 value for each vertical category of the form of a matrix. The 4 common keys are always
 * there. The single form has `OBC`; the split form has `OBC-A` and `OBC-B`. The own keys are in
 * the order of `SeatMatrixFacts.categories`.
 */
export type VerticalRecord<T> = Record<'UR' | 'SC' | 'ST' | 'EWS', T> &
  Partial<Record<'OBC' | 'OBC-A' | 'OBC-B', T>>;

/** 1 post of a drive. */
export interface PostFacts {
  code: string;
  names: { en: string; bn: string };
  total: number;
}

/** 1 horizontal kind of the seat matrix (for example ex-servicemen). */
export interface HorizontalKindFacts {
  code: string;
  names: { en: string; bn: string };
}

/** The seats of a cell by gender. */
export interface GenderSplit {
  M: number;
  F: number;
  T: number;
}

/**
 * 1 cell. `horizontal` has 1 own key for each kind of `horizontalKinds`, in that order (0 when the
 * file does not write the kind). `byGender` is `null` when the file has none; a missing key is 0.
 */
export interface SeatCellFacts {
  seats: number;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

/** The cells of 1 post (the cells of the form of the matrix). */
export interface SeatPostFacts {
  post: string;
  vertical: VerticalRecord<SeatCellFacts>;
}

/** The seat matrix of a drive. `posts` is in the order of the file. */
export interface SeatMatrixFacts {
  horizontalKinds: HorizontalKindFacts[];
  /** R1-89: the vertical categories of the form of the matrix, in the order of each output. */
  categories: VerticalCategory[];
  posts: SeatPostFacts[];
}

/** The totals of 1 post in the report. */
export interface SeatMatrixPostReport {
  post: string;
  total: number;
  vertical: VerticalRecord<number>;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

/** The totals of the seat matrix in the report. */
export interface SeatMatrixReport {
  posts: SeatMatrixPostReport[];
  totals: {
    total: number;
    vertical: VerticalRecord<number>;
    horizontal: Record<string, number>;
  };
}

export type DriveConfigResult =
  | { ok: true; facts: DriveFacts; rules: RuleConfig; canonicalText: string; contentHash: string }
  | { ok: false; errors: RuleError[] };

/** The age result of a candidate. It comes from the rule `age` only. */
export type AgeResult = 'meets' | 'over_age' | 'under_age' | 'no_band' | 'unknown';

/** The fee of a candidate: the total of each channel in paise, or the code of the engine. */
export type CandidateFee =
  | { rowId: string; online: number; esahaj?: number }
  | { code: 'no_fee_rule' | 'missing_value' | 'invalid_config'; params: Record<string, unknown> };

/** The result of 1 test candidate (design §8.4 step 2). */
export interface CandidateResult {
  id: string;
  overall: 'eligible' | 'not_eligible' | 'unknown';
  ageResult: AgeResult;
  bandId: string | null;
  /** The limits of the rule `age`. */
  limits: Record<string, unknown> | null;
  rules: { ruleId: string; outcome: Outcome; limits: Record<string, unknown> | null }[];
  /** The rules with the outcome `does_not_meet`, in the order of `rules`. */
  failedRules: string[];
  /** The rules with the outcome `unknown`, in the order of `rules`. */
  unknownRules: string[];
  fieldErrors: RuleError[];
  fee: CandidateFee;
  visibleFields: string[];
  requiredFields: string[];
  requiredDocuments: string[];
  configVersion: string | null;
}

/** 1 entry of the gap list of a drive: a rule that the parts of R1-09 cannot express. */
export interface NotConfiguredEntry {
  id: string;
  source: string;
  openPoint: string;
  note: string;
}

/** 1 combination of the gap check without an age band or without a fee row. */
export interface Gap {
  values: Record<string, string | boolean>;
  ageResult?: 'no_band';
  fee?: 'no_fee_rule';
}

/** The report of a run of the test candidates. It holds no clock time. */
export interface RunnerReport {
  status: 'passed' | 'failed' | 'invalid_file' | 'invalid_config';
  driveCode: string | null;
  version: number | null;
  contentHash: string | null;
  total: number;
  passed: number;
  failed: number;
  results: CandidateResult[];
  mismatches: { candidateId: string; path: string; expected: Json; actual: Json }[];
  openPointResults: {
    candidateId: string;
    openPoint: string;
    legacy: Json;
    actual: Json;
    differsFromLegacy: boolean;
  }[];
  gaps: Gap[];
  notConfigured: NotConfiguredEntry[];
  errors: RuleError[];
  /** The totals of the seat matrix: only when the configuration has a seat matrix (R1-11). */
  seatMatrix?: SeatMatrixReport;
}
