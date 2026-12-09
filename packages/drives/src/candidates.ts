import type { FieldConfig, RuleConfig, RuleError } from '@prb/rules';
import { ErrorList, childPath, failure, keyPath } from './errors.js';
import { checkFormatVersion, checkKeys, isIntegerIn, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import { bandAndFeeFields, gapCombinations } from './gaps.js';
import { checkText, readJsonObject } from './json-file.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import { checkNfc } from './loader.js';
import type { NotConfiguredEntry } from './types.js';

/** 1 test candidate that passed the checks. The objects are plain JSON objects. */
export interface CandidateEntry {
  id: string;
  values: { [key: string]: Json };
  expected: JsonObject;
  /** Present only with `openPoint`. */
  legacy?: JsonObject | null;
  openPoint?: string;
}

export interface CandidateFile {
  gapFields: string[];
  notConfigured: NotConfiguredEntry[];
  candidates: CandidateEntry[];
}

export type CandidateFileResult =
  { ok: true; file: CandidateFile } | { ok: false; errors: RuleError[] };

/** What the candidate file is checked against. */
export interface CandidateContext {
  driveCode: string;
  version: number;
  rules: RuleConfig;
  openPointIds: ReadonlySet<string>;
}

const ROOT_KEYS = [
  'formatVersion',
  'driveCode',
  'version',
  'gapFields',
  'notConfigured',
  'candidates',
];
const NOT_CONFIGURED_KEYS = ['id', 'source', 'openPoint', 'note'];
const CANDIDATE_KEYS = ['id', 'note', 'values', 'expected', 'legacy', 'openPoint'];
/** The keys of `expected` (the first 4 are required) and of `legacy`. */
export const EXPECTED_KEYS = [
  'overall',
  'ageResult',
  'bandId',
  'fee',
  'limits',
  'rules',
  'failedRules',
  'unknownRules',
  'fieldErrors',
  'visibleFields',
  'requiredFields',
  'requiredDocuments',
];
const TEXT_LIST_KEYS = [
  'failedRules',
  'unknownRules',
  'visibleFields',
  'requiredFields',
  'requiredDocuments',
];
const OVERALL = ['eligible', 'not_eligible', 'unknown'];
const AGE_RESULTS = ['meets', 'over_age', 'under_age', 'no_band', 'unknown'];
const OUTCOMES = ['meets', 'does_not_meet', 'unknown'];
const FEE_CODES = ['no_fee_rule', 'missing_value', 'invalid_config'];
const FEE_AMOUNT_KEYS = ['rowId', 'online', 'esahaj'];
const PERSONAL_FORMATS = ['name_en', 'name_bn', 'mobile_in', 'email'];
const PERSONAL_KEY = 'aadhaar';
const CANDIDATE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const NOT_CONFIGURED_ID = /^[a-z][a-z0-9_]{0,63}$/;

function isAmount(value: Json): boolean {
  return isIntegerIn(value, 0, Number.MAX_SAFE_INTEGER);
}

/** A value that must be 1 of a list of texts. */
function checkOneOf(
  value: Json,
  allowed: readonly string[],
  path: string,
  errors: ErrorList,
): void {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    errors.add(path, 'invalid_value');
  }
}

/** The entries of a list that are objects; each other entry gives `invalid_value`. */
function objectsOf(value: Json, path: string, errors: ErrorList): [JsonObject, string][] | null {
  if (!Array.isArray(value)) {
    errors.add(path, 'invalid_value');
    return null;
  }
  const found: [JsonObject, string][] = [];
  value.forEach((entry, index) => {
    const at = `${path}[${String(index)}]`;
    if (isObject(entry)) {
      found.push([entry, at]);
    } else {
      errors.add(at, 'invalid_value');
    }
  });
  return found;
}

function checkFee(fee: Json, path: string, errors: ErrorList): void {
  if (!isObject(fee)) {
    errors.add(path, 'invalid_value');
    return;
  }
  if (Object.hasOwn(fee, 'code')) {
    checkKeys(fee, ['code', 'params'], path, errors);
    checkOneOf(fee.code as Json, FEE_CODES, childPath(path, 'code'), errors);
    if (fee.params !== undefined && !isObject(fee.params)) {
      errors.add(childPath(path, 'params'), 'invalid_value');
    }
    return;
  }
  checkKeys(fee, FEE_AMOUNT_KEYS, path, errors);
  const online = required(fee, 'online', path, errors);
  if (online !== undefined && !isAmount(online)) {
    errors.add(childPath(path, 'online'), 'invalid_value');
  }
  if (fee.esahaj !== undefined && !isAmount(fee.esahaj)) {
    errors.add(childPath(path, 'esahaj'), 'invalid_value');
  }
  if (fee.rowId !== undefined && typeof fee.rowId !== 'string') {
    errors.add(childPath(path, 'rowId'), 'invalid_value');
  }
}

/** A list of objects with 2 required text keys and 1 optional key (`limits` or `params`). */
function checkEntries(
  value: Json,
  path: string,
  errors: ErrorList,
  keys: [string, string, string],
  checkSecond: (value: Json, at: string) => void,
  optionalOk: (value: Json) => boolean,
): void {
  const [first, second, optional] = keys;
  for (const [entry, at] of objectsOf(value, path, errors) ?? []) {
    checkKeys(entry, keys, at, errors);
    const one = required(entry, first, at, errors);
    if (one !== undefined && typeof one !== 'string') {
      errors.add(childPath(at, first), 'invalid_value');
    }
    const two = required(entry, second, at, errors);
    if (two !== undefined) {
      checkSecond(two, childPath(at, second));
    }
    const extra = entry[optional];
    if (extra !== undefined && !optionalOk(extra)) {
      errors.add(childPath(at, optional), 'invalid_value');
    }
  }
}

function checkExpected(expected: JsonObject, path: string, errors: ErrorList): void {
  checkKeys(expected, EXPECTED_KEYS, path, errors);
  const overall = required(expected, 'overall', path, errors);
  if (overall !== undefined) {
    checkOneOf(overall, OVERALL, childPath(path, 'overall'), errors);
  }
  const ageResult = required(expected, 'ageResult', path, errors);
  if (ageResult !== undefined) {
    checkOneOf(ageResult, AGE_RESULTS, childPath(path, 'ageResult'), errors);
  }
  const bandId = required(expected, 'bandId', path, errors);
  if (bandId !== undefined && bandId !== null && typeof bandId !== 'string') {
    errors.add(childPath(path, 'bandId'), 'invalid_value');
  }
  const fee = required(expected, 'fee', path, errors);
  if (fee !== undefined) {
    checkFee(fee, childPath(path, 'fee'), errors);
  }
  if (expected.limits !== undefined && expected.limits !== null && !isObject(expected.limits)) {
    errors.add(childPath(path, 'limits'), 'invalid_value');
  }
  const isLimits = (value: Json) => value === null || isObject(value);
  if (expected.rules !== undefined) {
    checkEntries(
      expected.rules,
      childPath(path, 'rules'),
      errors,
      ['ruleId', 'outcome', 'limits'],
      (value, at) => {
        checkOneOf(value, OUTCOMES, at, errors);
      },
      isLimits,
    );
  }
  if (expected.fieldErrors !== undefined) {
    checkEntries(
      expected.fieldErrors,
      childPath(path, 'fieldErrors'),
      errors,
      ['path', 'code', 'params'],
      (value, at) => {
        if (typeof value !== 'string') {
          errors.add(at, 'invalid_value');
        }
      },
      isObject,
    );
  }
  for (const key of TEXT_LIST_KEYS) {
    const list = expected[key];
    if (list === undefined) {
      continue;
    }
    const at = childPath(path, key);
    if (!Array.isArray(list)) {
      errors.add(at, 'invalid_value');
      continue;
    }
    list.forEach((entry, index) => {
      if (typeof entry !== 'string') {
        errors.add(`${at}[${String(index)}]`, 'invalid_value');
      }
    });
  }
}

/** A key of `values` whose field has a personal-data format, or the key `aadhaar`. */
function checkPersonalData(
  values: JsonObject,
  fields: ReadonlyMap<string, FieldConfig>,
  path: string,
  errors: ErrorList,
): void {
  for (const key of Object.keys(values)) {
    const field = fields.get(key);
    const personal =
      key === PERSONAL_KEY ||
      (field?.type === 'text' && PERSONAL_FORMATS.includes(field.format ?? ''));
    if (personal) {
      errors.add(keyPath(path, key), 'personal_data_not_allowed');
    }
  }
}

function checkOpenPoint(value: Json, path: string, context: CandidateContext, errors: ErrorList) {
  if (typeof value !== 'string') {
    errors.add(path, 'invalid_value');
  } else if (!context.openPointIds.has(value)) {
    errors.add(path, 'unknown_open_point');
  }
}

function checkCandidate(
  candidate: JsonObject,
  path: string,
  context: CandidateContext,
  fields: ReadonlyMap<string, FieldConfig>,
  seen: Set<string>,
  errors: ErrorList,
): void {
  checkKeys(candidate, CANDIDATE_KEYS, path, errors);
  const id = required(candidate, 'id', path, errors);
  if (id !== undefined) {
    const at = childPath(path, 'id');
    if (typeof id !== 'string' || !CANDIDATE_ID.test(id)) {
      errors.add(at, 'invalid_value');
    } else if (seen.has(id)) {
      errors.add(at, 'duplicate_id');
    } else {
      seen.add(id);
    }
  }
  if (candidate.note !== undefined) {
    checkText(candidate.note, childPath(path, 'note'), errors, DRIVE_LIMITS.longText, 0);
  }
  const values = required(candidate, 'values', path, errors);
  if (values !== undefined) {
    if (isObject(values)) {
      checkPersonalData(values, fields, childPath(path, 'values'), errors);
    } else {
      errors.add(childPath(path, 'values'), 'invalid_value');
    }
  }
  const expected = required(candidate, 'expected', path, errors);
  if (expected !== undefined) {
    if (isObject(expected)) {
      checkExpected(expected, childPath(path, 'expected'), errors);
    } else {
      errors.add(childPath(path, 'expected'), 'invalid_value');
    }
  }
  const legacy = candidate.legacy;
  if (isObject(legacy)) {
    checkKeys(legacy, EXPECTED_KEYS, childPath(path, 'legacy'), errors);
  } else if (legacy !== undefined && legacy !== null) {
    errors.add(childPath(path, 'legacy'), 'invalid_value');
  }
  const openPoint = candidate.openPoint;
  if (openPoint !== undefined) {
    checkOpenPoint(openPoint, childPath(path, 'openPoint'), context, errors);
  }
  // `legacy` and `openPoint` come together.
  if (legacy !== undefined && openPoint === undefined) {
    errors.add(childPath(path, 'openPoint'), 'open_point_missing');
  } else if (legacy === undefined && openPoint !== undefined) {
    errors.add(childPath(path, 'legacy'), 'missing');
  }
}

function checkCandidates(root: JsonObject, context: CandidateContext, errors: ErrorList): void {
  const candidates = required(root, 'candidates', '', errors);
  if (candidates === undefined) {
    return;
  }
  if (!Array.isArray(candidates) || candidates.length === 0) {
    errors.add('candidates', 'invalid_value');
    return;
  }
  if (candidates.length > DRIVE_LIMITS.candidates) {
    errors.add('candidates', 'too_large', { max: DRIVE_LIMITS.candidates });
    return;
  }
  const fields = new Map(context.rules.form.fields.map((field) => [field.id, field]));
  const seen = new Set<string>();
  candidates.forEach((candidate, index) => {
    const path = `candidates[${String(index)}]`;
    if (isObject(candidate)) {
      checkCandidate(candidate, path, context, fields, seen, errors);
    } else {
      errors.add(path, 'invalid_value');
    }
  });
}

function checkGapFields(root: JsonObject, rules: RuleConfig, errors: ErrorList): void {
  const gapFields = required(root, 'gapFields', '', errors);
  if (gapFields === undefined) {
    return;
  }
  if (!Array.isArray(gapFields)) {
    errors.add('gapFields', 'invalid_value');
    return;
  }
  if (gapFields.length > DRIVE_LIMITS.gapFields) {
    errors.add('gapFields', 'too_large', { max: DRIVE_LIMITS.gapFields });
    return;
  }
  const seen = new Set<string>();
  let ok = true;
  for (const [index, entry] of gapFields.entries()) {
    const field =
      typeof entry === 'string' ? rules.form.fields.find((item) => item.id === entry) : undefined;
    const usable = field !== undefined && (field.type === 'pick_list' || field.type === 'yes_no');
    if (!usable || seen.has(field.id)) {
      errors.add(`gapFields[${String(index)}]`, 'invalid_value');
      ok = false;
    } else {
      seen.add(field.id);
    }
  }
  if (!ok) {
    return;
  }
  const missing = bandAndFeeFields(rules).filter((field) => !seen.has(field));
  for (const field of missing) {
    errors.add('gapFields', 'gap_field_missing', { field });
  }
  if (missing.length === 0 && gapCombinations(rules, [...seen]) > DRIVE_LIMITS.gapCombinations) {
    errors.add('gapFields', 'too_large', { max: DRIVE_LIMITS.gapCombinations });
  }
}

function checkNotConfigured(root: JsonObject, context: CandidateContext, errors: ErrorList): void {
  const list = root.notConfigured;
  if (list === undefined) {
    return;
  }
  if (Array.isArray(list) && list.length > DRIVE_LIMITS.notConfigured) {
    errors.add('notConfigured', 'too_large', { max: DRIVE_LIMITS.notConfigured });
    return;
  }
  for (const [entry, at] of objectsOf(list, 'notConfigured', errors) ?? []) {
    checkKeys(entry, NOT_CONFIGURED_KEYS, at, errors);
    const id = required(entry, 'id', at, errors);
    if (id !== undefined && (typeof id !== 'string' || !NOT_CONFIGURED_ID.test(id))) {
      errors.add(childPath(at, 'id'), 'invalid_value');
    }
    const source = required(entry, 'source', at, errors);
    if (source !== undefined) {
      checkText(source, childPath(at, 'source'), errors, DRIVE_LIMITS.sourceLength);
    }
    const openPoint = required(entry, 'openPoint', at, errors);
    if (openPoint !== undefined) {
      checkOpenPoint(openPoint, childPath(at, 'openPoint'), context, errors);
    }
    const note = required(entry, 'note', at, errors);
    if (note !== undefined) {
      checkText(note, childPath(at, 'note'), errors, DRIVE_LIMITS.longText);
    }
  }
}

/** A value that must equal the value of the configuration. */
function checkSameAs(
  root: JsonObject,
  key: 'driveCode' | 'version',
  expected: string | number,
  errors: ErrorList,
): void {
  const value = required(root, key, '', errors);
  if (value === undefined) {
    return;
  }
  if (typeof value !== typeof expected || (key === 'version' && !Number.isInteger(value))) {
    errors.add(key, 'invalid_value');
  } else if (value !== expected) {
    errors.add(key, 'candidate_set_mismatch');
  }
}

/** The file data as plain JSON objects (the file passed its checks). */
function fileOf(text: string): CandidateFile {
  const root = JSON.parse(text) as JsonObject;
  const notConfigured = (root.notConfigured ?? []) as JsonObject[];
  return {
    gapFields: root.gapFields as string[],
    notConfigured: notConfigured.map((entry) => ({
      id: entry.id as string,
      source: entry.source as string,
      openPoint: entry.openPoint as string,
      note: entry.note as string,
    })),
    candidates: (root.candidates as JsonObject[]).map((candidate) => ({
      id: candidate.id as string,
      values: candidate.values as JsonObject,
      expected: candidate.expected as JsonObject,
      ...(candidate.openPoint === undefined
        ? {}
        : {
            legacy: candidate.legacy as JsonObject | null,
            openPoint: candidate.openPoint as string,
          }),
    })),
  };
}

/**
 * Reads a test candidate file `v<n>.candidates.json` and checks it against its configuration and
 * the open point list. Never throws.
 */
export function parseCandidateFile(
  bytes: Uint8Array,
  context: CandidateContext,
): CandidateFileResult {
  const read = readJsonObject(bytes, DRIVE_LIMITS.candidateBytes);
  if (!read.ok) {
    return read;
  }
  const root = read.root;
  const errors = new ErrorList();
  checkKeys(root, ROOT_KEYS, '', errors);
  checkFormatVersion(root, errors);
  checkSameAs(root, 'driveCode', context.driveCode, errors);
  checkSameAs(root, 'version', context.version, errors);
  checkGapFields(root, context.rules, errors);
  checkNotConfigured(root, context, errors);
  checkCandidates(root, context, errors);
  checkNfc(root, '', errors);
  if (errors.size > 0) {
    return failure(errors);
  }
  return { ok: true, file: fileOf(read.text) };
}
