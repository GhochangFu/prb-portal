import type { RuleConfig, RuleError } from '@prb/rules';

/** The edit window of a drive. The date-times as written (IST) and as UTC instants. */
export interface EditWindowFacts {
  opensAt: string;
  closesAt: string;
  /** UTC, for example 2024-03-31T18:30:00.000Z. */
  opensAtInstant: string;
  closesAtInstant: string;
  maxEdits: number;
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
}

export type DriveConfigResult =
  | { ok: true; facts: DriveFacts; rules: RuleConfig; canonicalText: string; contentHash: string }
  | { ok: false; errors: RuleError[] };
