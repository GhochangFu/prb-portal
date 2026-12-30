import { latestDayOf } from './latest-day.js';
import type { RuleConfig, RuleError } from '@prb/rules';
import { parseCandidateFile } from './candidates.js';
import type { CandidateEntry } from './candidates.js';
import { evaluateCandidate } from './evaluate.js';
import type { JsonObject } from './facts.js';
import { findGaps } from './gaps.js';
import type { Json } from './json.js';
import { loadDriveConfig } from './loader.js';
import type { AreaCodes } from './profile-areas.js';
import { parseOpenPoints } from './open-points.js';
import { seatMatrixTotals } from './seat-matrix.js';
import type { CandidateFee, CandidateResult, RunnerReport } from './types.js';

export { evaluateCandidate } from './evaluate.js';

/** The files of 1 run: the configuration, its candidate file and the open point list. */
export interface DriveFiles {
  /** The path of the configuration file, for its file name rule (`<driveCode>/v<n>.json`). */
  configPath: string;
  config: Uint8Array;
  candidates: Uint8Array;
  /** `null`: no open point list (an empty list). */
  openPoints: Uint8Array | null;
  /** Passed to loadDriveConfig (R1-87 planner decision P3). */
  areaCodes?: AreaCodes;
}

type Mismatch = RunnerReport['mismatches'][number];
type OpenPointResult = RunnerReport['openPointResults'][number];
type Head = Pick<RunnerReport, 'driveCode' | 'version' | 'contentHash'>;

/** The fixed made-up value of a required field with a personal-data format. */
const FIXED_VALUES: Readonly<Record<string, string>> = {
  name_en: 'Test Candidate',
  name_bn: 'পরীক্ষা প্রার্থী',
  mobile_in: '9000000001',
  email: 'test@example.invalid',
};
const FEE_AMOUNT_KEYS = ['rowId', 'online', 'esahaj'] as const;

/** Deep equality of JSON data. The key order of an object has no effect. */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((entry, index) => jsonEqual(entry, b[index]))
    );
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]))
  );
}

function toJson(value: unknown): Json {
  return value as Json;
}

/** The values of a candidate, with the fixed made-up value of each required personal field. */
function valuesWithFixed(rules: RuleConfig, values: JsonObject): Record<string, unknown> {
  const filled: Record<string, unknown> = { ...values };
  for (const field of rules.form.fields) {
    const fixed = field.type === 'text' ? FIXED_VALUES[field.format ?? ''] : undefined;
    if (field.required && fixed !== undefined && !Object.hasOwn(filled, field.id)) {
      filled[field.id] = fixed;
    }
  }
  return filled;
}

/**
 * True when each entry of the expected list equals the entry of the result at the same index, for
 * the 2 keys and, where the expected entry has it, the optional key.
 */
function listMatches(
  expected: Json,
  actual: readonly object[],
  keys: readonly string[],
  optional: string,
): boolean {
  if (!Array.isArray(expected) || expected.length !== actual.length) {
    return false;
  }
  return expected.every((entry, index) => {
    const want = entry as JsonObject;
    const got = actual[index] as Record<string, unknown>;
    return (
      keys.every((key) => jsonEqual(want[key], got[key])) &&
      (!Object.hasOwn(want, optional) || jsonEqual(want[optional], got[optional]))
    );
  });
}

function feeMismatches(id: string, expected: JsonObject, actual: CandidateFee): Mismatch[] {
  const whole: Mismatch = { candidateId: id, path: 'fee', expected, actual: toJson(actual) };
  if (Object.hasOwn(expected, 'code')) {
    const same =
      'code' in actual &&
      actual.code === expected.code &&
      (!Object.hasOwn(expected, 'params') || jsonEqual(expected.params, actual.params));
    return same ? [] : [whole];
  }
  if (!('rowId' in actual)) {
    return [whole];
  }
  const amounts: Record<string, Json> = { ...actual };
  return FEE_AMOUNT_KEYS.filter(
    (key) => Object.hasOwn(expected, key) && !jsonEqual(expected[key], amounts[key] ?? null),
  ).map((key) => ({
    candidateId: id,
    path: `fee.${key}`,
    expected: expected[key] as Json,
    actual: amounts[key] ?? null,
  }));
}

/** The keys of `expected` whose value differs from the result. Only the present keys count. */
function mismatchesOf(id: string, expected: JsonObject, result: CandidateResult): Mismatch[] {
  const view = result as unknown as Record<string, Json>;
  const found: Mismatch[] = [];
  for (const key of Object.keys(expected)) {
    const want = expected[key] as Json;
    const actual = view[key] ?? null;
    let same: boolean;
    if (key === 'fee') {
      found.push(...feeMismatches(id, want as JsonObject, result.fee));
      continue;
    } else if (key === 'rules') {
      same = listMatches(want, result.rules, ['ruleId', 'outcome'], 'limits');
    } else if (key === 'fieldErrors') {
      same = listMatches(want, result.fieldErrors, ['path', 'code'], 'params');
    } else {
      same = jsonEqual(want, actual);
    }
    if (!same) {
      found.push({ candidateId: id, path: key, expected: want, actual });
    }
  }
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function openPointResultOf(
  candidate: CandidateEntry,
  openPoint: string,
  result: CandidateResult,
): OpenPointResult {
  const legacy = candidate.legacy ?? null;
  if (legacy === null) {
    return { candidateId: candidate.id, openPoint, legacy, actual: null, differsFromLegacy: true };
  }
  const view = result as unknown as Record<string, Json>;
  const actual: Record<string, Json> = {};
  for (const key of Object.keys(legacy)) {
    actual[key] = JSON.parse(JSON.stringify(view[key] ?? null)) as Json;
  }
  const differs = Object.keys(legacy).some((key) => !jsonEqual(legacy[key], actual[key]));
  return { candidateId: candidate.id, openPoint, legacy, actual, differsFromLegacy: differs };
}

/** A report in which no candidate ran. */
function emptyReport(
  status: 'invalid_file' | 'invalid_config',
  head: Head,
  errors: RuleError[],
): RunnerReport {
  return {
    status,
    ...head,
    total: 0,
    passed: 0,
    failed: 0,
    results: [],
    mismatches: [],
    openPointResults: [],
    gaps: [],
    notConfigured: [],
    errors,
  };
}

/** An error of the open point list, with the prefix `openPoints`. */
function openPointError(error: RuleError): RuleError {
  return { ...error, path: error.path === '' ? 'openPoints' : `openPoints.${error.path}` };
}

/**
 * Loads the configuration and the candidate file, runs each candidate and the gap check (design
 * §8.4 step 2). The report holds no clock time. Never throws.
 */
export function runDrive(files: DriveFiles): RunnerReport {
  const config = loadDriveConfig(
    files.config,
    files.configPath,
    files.areaCodes === undefined ? {} : { areaCodes: files.areaCodes },
  );
  if (!config.ok) {
    return emptyReport(
      'invalid_config',
      { driveCode: null, version: null, contentHash: null },
      config.errors,
    );
  }
  const head: Head = {
    driveCode: config.facts.driveCode,
    version: config.facts.version,
    contentHash: config.contentHash,
  };
  const points = parseOpenPoints(files.openPoints);
  if (!points.ok) {
    return emptyReport('invalid_file', head, points.errors.map(openPointError));
  }
  const parsed = parseCandidateFile(files.candidates, {
    driveCode: config.facts.driveCode,
    version: config.facts.version,
    rules: config.rules,
    openPointIds: new Set(points.points.map((point) => point.id)),
  });
  if (!parsed.ok) {
    return emptyReport('invalid_file', head, parsed.errors);
  }
  const { file } = parsed;
  // R1-153: the invented candidates apply on the last date to apply.
  const day = latestDayOf(config.facts, new Date(config.facts.closesAtInstant));
  const results: CandidateResult[] = [];
  const mismatches: Mismatch[] = [];
  const openPointResults: OpenPointResult[] = [];
  let passed = 0;
  for (const candidate of file.candidates) {
    const values = valuesWithFixed(config.rules, candidate.values);
    const result = evaluateCandidate(config.rules, candidate.id, values, day);
    results.push(result);
    const found = mismatchesOf(candidate.id, candidate.expected, result);
    mismatches.push(...found);
    if (found.length === 0) {
      passed += 1;
    }
    if (candidate.openPoint !== undefined) {
      openPointResults.push(openPointResultOf(candidate, candidate.openPoint, result));
    }
  }
  const gaps = findGaps(config.rules, file.gapFields);
  const total = file.candidates.length;
  const { posts, seatMatrix } = config.facts;
  return {
    status: mismatches.length > 0 || gaps.length > 0 ? 'failed' : 'passed',
    ...head,
    total,
    passed,
    failed: total - passed,
    results,
    mismatches,
    openPointResults,
    gaps,
    notConfigured: file.notConfigured,
    errors: [],
    ...(posts !== null && seatMatrix !== null
      ? { seatMatrix: seatMatrixTotals(posts, seatMatrix) }
      : {}),
  };
}
