import type { Outcome, RuleConfig, RuleError } from '@prb/rules';
import type { Json } from './json.js';

/** The edit window of a drive. The date-times as written (IST) and as UTC instants. */
export interface EditWindowFacts {
  opensAt: string;
  closesAt: string;
  /** UTC, for example 2024-03-31T18:30:00.000Z. */
  opensAtInstant: string;
  closesAtInstant: string;
  maxEdits: number;
}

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
}
