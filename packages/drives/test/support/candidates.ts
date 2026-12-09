import type { DriveFiles } from '../../src/index.js';
import type { FileCopy } from './edit.js';
import { driveBytes, drivePath } from './files.js';

/** A test candidate as the candidate file holds it. */
export interface TestCandidate {
  id: string;
  note?: string;
  values: Record<string, unknown>;
  expected: Record<string, unknown>;
  legacy?: Record<string, unknown> | null;
  openPoint?: string;
}

/**
 * The `gapFields` of the committed candidate file of each acceptance drive. Each field of a band or
 * fee `when` must be in the list (TC-R1-10-90).
 */
export const COMMITTED_GAP_FIELDS: Readonly<Record<string, readonly string[]>> = {
  kp_si_2023: ['category', 'gender', 'domicile_state', 'departmental'],
  kp_cons_2024: ['category', 'gender', 'domicile_state', 'service_group'],
  wbp_si_2024: ['category', 'gender', 'domicile_state', 'departmental'],
  wbp_cons_2024: ['category', 'gender', 'domicile_state', 'service_group'],
};

/**
 * The text of a candidate file (`version` 1, the committed `gapFields` of the drive, or `[]` for
 * another code, unless `more` gives them).
 */
export function candidateText(
  code: string,
  candidates: readonly unknown[],
  more: Record<string, unknown> = {},
): string {
  const file = {
    formatVersion: 1,
    driveCode: code,
    version: 1,
    gapFields: COMMITTED_GAP_FIELDS[code] ?? [],
    candidates,
    ...more,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** The bytes of a candidate file for a drive. */
export function candidateBytes(
  code: string,
  candidates: readonly unknown[],
  more: Record<string, unknown> = {},
): Uint8Array {
  return new TextEncoder().encode(candidateText(code, candidates, more));
}

/** The base values of a test candidate of exam 32 (the plan, "Base values of a test candidate"). */
export function base32(): Record<string, unknown> {
  return {
    ews: false,
    service_group: 'N',
    service_years: 0,
    service_months: 0,
    service_days: 0,
    nco: false,
    msp: false,
    class_x_year: 2015,
    hs_passed: true,
    hs_year: 2017,
  };
}

/** The values of `c32-sample`: base values, M, G, West Bengal, born 1999-06-15. */
export function sample32(): Record<string, unknown> {
  return {
    ...base32(),
    gender: 'M',
    category: 'G',
    domicile_state: '36',
    birth_date: '1999-06-15',
  };
}

/** The expected result of `c32-sample` (the 4 required keys). */
export function sampleExpected32(): Record<string, unknown> {
  return {
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'g_mf',
    fee: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
  };
}

/** An open point of a test list. */
export function testPoint(
  id: string,
  drives: string[] = ['kp_cons_2024'],
): Record<string, unknown> {
  return {
    id,
    source: 'doc 07 §8 point 4',
    drives,
    current: 'The text of the current state.',
    question: 'The question for the owner?',
    options: ['A: the first option.', 'B: the second option.'],
    recommendation: 'A.',
  };
}

/** The bytes of an open point list. */
export function openPointBytes(points: readonly unknown[], more: Record<string, unknown> = {}) {
  return new TextEncoder().encode(
    `${JSON.stringify({ formatVersion: 1, points, ...more }, null, 2)}\n`,
  );
}

/** The input of `runDrive` for exam 32 (or for a copy of its configuration). */
export function files32(
  candidates: Uint8Array,
  openPoints: Uint8Array | null = null,
  config: FileCopy = { bytes: driveBytes('kp_cons_2024'), path: drivePath('kp_cons_2024') },
): DriveFiles {
  return { configPath: config.path, config: config.bytes, candidates, openPoints };
}
