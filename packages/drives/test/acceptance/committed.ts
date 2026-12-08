/** Reads the committed acceptance files and runs them (1 run for each drive). */
import { expect } from 'vitest';
import { runDrive } from '../../src/index.js';
import type { CandidateResult, RunnerReport } from '../../src/index.js';
import { driveBytes, drivePath, driveText, rootBytes } from '../support/files.js';
import { buildCandidates, caseId } from './build-candidates.js';
import type { CandidateSource } from './build-candidates.js';
import { DRIVE_CODE } from './tables/base.js';
import type { AcceptanceCase } from './tables/eligibility.js';

export const CANDIDATE_FILE = 'v1.candidates.json';
export const REPORT_FILE = 'v1.report.json';

/** The 4 acceptance drives. */
export const ACCEPTANCE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'];

/** The report of a run of the files of a drive, with a candidate file text. */
export function reportOf(code: string, candidates: Uint8Array): RunnerReport {
  return runDrive({
    configPath: drivePath(code),
    config: driveBytes(code),
    candidates,
    openPoints: rootBytes('open-points.json'),
  });
}

/** The committed report file of a drive, as text. */
export function committedReportText(code: string): string {
  return driveText(code, REPORT_FILE);
}

/** The committed report file of a drive, as an object. */
export function committedReportFile(code: string): RunnerReport {
  return JSON.parse(committedReportText(code)) as RunnerReport;
}

/** The candidates of the committed candidate file of a drive. */
export function committedCandidates(code: string): CandidateSource[] {
  const file = JSON.parse(driveText(code, CANDIDATE_FILE)) as { candidates: CandidateSource[] };
  return file.candidates;
}

const reports = new Map<string, RunnerReport>();

/** The report of a run of the committed files of a drive (configuration, candidates, open points). */
export function committedReport(code: string): RunnerReport {
  let report = reports.get(code);
  if (report === undefined) {
    report = reportOf(code, driveBytes(code, CANDIDATE_FILE));
    reports.set(code, report);
  }
  return report;
}

/** The result of a candidate in the committed run of its drive. */
export function resultOf(code: string, id: string): CandidateResult {
  const report = committedReport(code);
  const result = report.results.find((entry) => entry.id === id);
  if (result === undefined) {
    throw new Error(`${code}: no result for ${id} (${report.status})`);
  }
  return result;
}

/** The candidates of a committed file whose id starts with a prefix. */
export function committedWith(code: string, prefix: string): CandidateSource[] {
  return committedCandidates(code).filter((candidate) => candidate.id.startsWith(prefix));
}

/** A list of the result, with only the keys that the expected entries have. */
function projected(actual: readonly object[], expected: unknown): unknown[] {
  if (!Array.isArray(expected)) {
    return [...actual];
  }
  return actual.map((entry, index) => {
    const want = (expected[index] ?? {}) as Record<string, unknown>;
    const got = entry as Record<string, unknown>;
    return Object.fromEntries(Object.keys(want).map((key) => [key, got[key]]));
  });
}

/**
 * Asserts each key of `expected` against the result of the committed run. `rules` and
 * `fieldErrors`: each entry with the keys of the expected entry (as the runner compares them).
 */
export function expectResult(code: string, candidate: CandidateSource): CandidateResult {
  const result = resultOf(code, candidate.id);
  const view = result as unknown as Record<string, unknown>;
  for (const [key, want] of Object.entries(candidate.expected)) {
    const got =
      key === 'rules'
        ? projected(result.rules, want)
        : key === 'fieldErrors'
          ? projected(result.fieldErrors, want)
          : view[key];
    expect(got, `${candidate.id} ${key}`).toEqual(want);
  }
  const mismatches = committedReport(code).mismatches.filter(
    (entry) => entry.candidateId === candidate.id,
  );
  expect(mismatches, candidate.id).toStrictEqual([]);
  return result;
}

/** A table case: its drive, its committed candidate and its result in the committed run. */
export interface CaseRun {
  code: string;
  candidate: CandidateSource;
  result: CandidateResult;
}

/**
 * The committed candidate of a table case equals the candidate made from the table, and its result
 * has each key of `expected` (no mismatch).
 */
export function expectCase(entry: AcceptanceCase): CaseRun {
  const code = DRIVE_CODE[entry.exam];
  const id = caseId(entry);
  const committed = committedCandidates(code).filter((candidate) => candidate.id === id);
  const built = buildCandidates(code).filter((candidate) => candidate.id === id);
  expect(built, id).toHaveLength(1);
  expect(committed, id).toStrictEqual(built);
  const candidate = committed[0] as CandidateSource;
  return { code, candidate, result: expectResult(code, candidate) };
}

/** The entry of `openPointResults` of a candidate in the committed run of its drive. */
export function openPointResultOf(code: string, id: string) {
  return committedReport(code).openPointResults.find((entry) => entry.candidateId === id);
}
