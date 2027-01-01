import { ErrorList, childPath, echo, indexPath, keyPath } from './errors.js';
import { checkCondition } from './condition-schema.js';
import type { SchemaState } from './condition-schema.js';
import * as leaf from './leaf.js';
import { countCodePoints } from './formats.js';
import {
  COMPARE_OPS,
  FIELD_TYPES,
  FORMAT_NAMES,
  LIMITS,
  MAX_LIST,
  MAX_SECTIONS,
  RESERVED_NAMES,
  SERVICE_KEYS,
  UPLOAD_LIMITS,
} from './limits.js';
import { INVALID, TOO_LARGE, isSnapObject, snapshot } from './snapshot.js';
import type { Snap, SnapObject } from './snapshot.js';
import { CONFIG_MARK } from './types.js';
import type { ParseResult, RuleConfig } from './types.js';
import { parseIsoDate } from './dates.js';
import { checkReferences } from './references.js';

const ROOT_KEYS = [
  'schemaVersion',
  'version',
  'form',
  'eligibility',
  'fee',
  'documents',
  'age',
  'profileAreas',
];
const FORM_KEYS = ['sections', 'fields', 'crossFieldRules'];
const SECTION_KEYS = ['id', 'title'];
const FIELD_KEYS = ['id', 'section', 'type', 'label', 'help', 'required', 'showIf'];
const OPTION_KEYS = ['code', 'label', 'allowedFor'];
const LOCAL_TEXT_KEYS = ['en', 'bn'];
const CROSS_KEYS = ['id', 'left', 'op', 'right', 'offset'];
const RULE_KEYS = ['id', 'kind', 'when', 'check'];
const AGE_KEYS = ['birthDateField', 'referenceDate', 'bands'];
const BAND_KEYS = [
  'id',
  'when',
  'minYears',
  'maxYears',
  'minService',
  'minAgeAfterService',
  'serviceFields',
];
const FEE_KEYS = ['rows'];
const ROW_KEYS = ['id', 'when', 'applicationFee', 'processingCharge', 'channels'];
const DOCUMENT_KEYS = [
  'id',
  'label',
  'caption',
  'note',
  'requiredIf',
  'contentTypes',
  'minKb',
  'maxKb',
  'details',
];
/** The keys of `note` of a document (R1-169). Both are necessary. */
const NOTE_KEYS = ['when', 'text'];
/** The keys of 1 entry of `profileAreas` (R1-87). All 3 are necessary. */
const AREA_KEYS = ['field', 'districts', 'subdivisions'];
const AREA_LISTS = ['districts', 'subdivisions'] as const;
/** The ids that the engine uses for its own rules. */
const ENGINE_RULE_IDS = ['age', 'min_service', 'min_age_after_service'];

const MAX_CHANNELS = 20;
const MIN_REFERENCE_YEAR = 1900;
const MAX_REFERENCE_YEAR = 2200;

/** True when the node is the marker of a value that was not JSON data (its error exists). */
function isInvalid(node: Snap | undefined): boolean {
  return node === INVALID;
}

/** The node as an object, or `null` with an error. */
function asObject(node: Snap | undefined, path: string, errors: ErrorList): SnapObject | null {
  if (isSnapObject(node)) {
    return node;
  }
  if (!isInvalid(node)) {
    errors.add(path, 'invalid_value');
  }
  return null;
}

/** The node as a list with `min` to `max` entries, or `null` with an error. */
function asList(
  node: Snap | undefined,
  path: string,
  errors: ErrorList,
  min: number,
  max: number,
): Snap[] | null {
  if (node === TOO_LARGE) {
    errors.add(path, 'too_large', { max });
    return null;
  }
  if (!Array.isArray(node)) {
    if (!isInvalid(node)) {
      errors.add(path, 'invalid_value');
    }
    return null;
  }
  if (node.length < min) {
    errors.add(path, 'invalid_value');
    return null;
  }
  if (node.length > max) {
    errors.add(path, 'too_large', { max });
    return null;
  }
  return node;
}

/** Checks 1 leaf value with a schema. */
function checkLeaf(
  node: SnapObject,
  key: string,
  schema: Parameters<typeof leaf.isValid>[0],
  path: string,
  errors: ErrorList,
): void {
  const value = node[key];
  if (!leaf.isValid(schema, value) && !isInvalid(value)) {
    errors.add(childPath(path, key), 'invalid_value');
  }
}

/** The id at `node.id` when it is valid, else `null`. No error. */
function peekId(node: SnapObject, schema: Parameters<typeof leaf.isValid>[0]): string | null {
  const id = node.id;
  if (typeof id === 'string' && leaf.isValid(schema, id) && !RESERVED_NAMES.includes(id)) {
    return id;
  }
  return null;
}

/** Checks the id of a node. Gives the id when it is valid. */
function checkId(
  node: SnapObject,
  schema: Parameters<typeof leaf.isValid>[0],
  path: string,
  errors: ErrorList,
  engineIds: readonly string[] = [],
): string | null {
  const id = node.id;
  const at = childPath(path, 'id');
  if (!leaf.isValid(schema, id)) {
    if (!isInvalid(id)) {
      errors.add(at, 'invalid_value');
    }
    return null;
  }
  if (typeof id === 'string' && (RESERVED_NAMES.includes(id) || engineIds.includes(id))) {
    errors.add(at, 'reserved_id', { id });
    return null;
  }
  return typeof id === 'string' ? id : null;
}

/** Checks a text in English and in Bengali. */
function checkLocalText(
  node: Snap | undefined,
  path: string,
  max: number,
  errors: ErrorList,
): void {
  const text = asObject(node, path, errors);
  if (text === null) {
    return;
  }
  leaf.checkKeys(text, LOCAL_TEXT_KEYS, path, errors);
  for (const language of LOCAL_TEXT_KEYS) {
    const value = text[language];
    const at = childPath(path, language);
    if (typeof value !== 'string' || value.trim() === '') {
      if (value !== INVALID) {
        errors.add(at, 'missing_label');
      }
    } else if (value.length > 2 * max || countCodePoints(value) > max) {
      errors.add(at, 'too_long', { max });
    }
  }
}

/** Checks a condition that can be absent. */
function checkOptionalCondition(
  node: SnapObject,
  key: string,
  path: string,
  state: SchemaState,
): void {
  const value = node[key];
  if (value !== undefined) {
    checkCondition(value, childPath(path, key), state);
  }
}

type PartResult = 'ok' | 'unknown' | 'invalid';

/** Checks an `unknown_part` text: the value of `key` must be in `names`. */
function checkPart(
  node: SnapObject,
  key: string,
  names: readonly string[],
  path: string,
  errors: ErrorList,
): PartResult {
  const value = node[key];
  const at = childPath(path, key);
  if (typeof value !== 'string') {
    if (!isInvalid(value)) {
      errors.add(at, 'invalid_value');
    }
    return 'invalid';
  }
  if (!names.includes(value)) {
    const text = echo(value);
    errors.add(at, 'unknown_part', text === undefined ? {} : { value: text });
    return 'unknown';
  }
  return 'ok';
}

function checkBoolean(node: SnapObject, key: string, path: string, errors: ErrorList): void {
  const value = node[key];
  if (typeof value !== 'boolean' && !isInvalid(value)) {
    errors.add(childPath(path, key), 'invalid_value');
  }
}

function checkSections(form: SnapObject, state: SchemaState): void {
  const path = 'form.sections';
  const list = asList(form.sections, path, state.errors, 1, MAX_SECTIONS);
  list?.forEach((entry, index) => {
    const at = indexPath(path, index);
    const section = asObject(entry, at, state.errors);
    if (section === null) {
      return;
    }
    leaf.checkKeys(section, SECTION_KEYS, at, state.errors);
    checkId(section, leaf.otherId, at, state.errors);
    checkLocalText(section.title, childPath(at, 'title'), LIMITS.labelLength, state.errors);
  });
}

function checkOptions(field: SnapObject, path: string, state: SchemaState): void {
  const at = childPath(path, 'options');
  const list = asList(field.options, at, state.errors, 1, LIMITS.options);
  list?.forEach((entry, index) => {
    const optionAt = indexPath(at, index);
    const option = asObject(entry, optionAt, state.errors);
    if (option === null) {
      return;
    }
    leaf.checkKeys(option, OPTION_KEYS, optionAt, state.errors);
    checkLeaf(option, 'code', leaf.optionCode, optionAt, state.errors);
    checkLocalText(option.label, childPath(optionAt, 'label'), LIMITS.labelLength, state.errors);
    checkAllowedFor(option, optionAt, state.errors);
  });
}

/**
 * R1-93: the key `allowedFor` of an option, when present, is a list of 1 or more option codes with
 * no repeat. checkReferences checks that each code is an option of the `limitBy` field.
 */
function checkAllowedFor(option: SnapObject, path: string, errors: ErrorList): void {
  if (option.allowedFor === undefined) {
    return;
  }
  const at = childPath(path, 'allowedFor');
  const list = asList(option.allowedFor, at, errors, 1, LIMITS.options);
  list?.forEach((entry, index) => {
    const entryAt = indexPath(at, index);
    if (!leaf.isValid(leaf.optionCode, entry)) {
      if (!isInvalid(entry)) {
        errors.add(entryAt, 'invalid_value');
      }
    } else if (list.indexOf(entry) !== index) {
      errors.add(entryAt, 'duplicate');
    }
  });
}

function checkNumberRange(field: SnapObject, path: string, errors: ErrorList): void {
  checkLeaf(field, 'min', leaf.bound, path, errors);
  checkLeaf(field, 'max', leaf.bound, path, errors);
  checkLeaf(field, 'decimals', leaf.decimals, path, errors);
  const { min, max } = field;
  if (leaf.isValid(leaf.bound, min) && leaf.isValid(leaf.bound, max)) {
    if ((min as number) > (max as number)) {
      errors.add(childPath(path, 'min'), 'invalid_value');
    }
  }
}

function checkFormat(field: SnapObject, path: string, errors: ErrorList): void {
  if (field.format !== undefined) {
    checkPart(field, 'format', FORMAT_NAMES, path, errors);
  }
}

function checkField(entry: Snap | undefined, index: number, state: SchemaState): void {
  const path = indexPath('form.fields', index);
  const field = asObject(entry, path, state.errors);
  if (field === null) {
    return;
  }
  const record = {
    index,
    path,
    id: peekId(field, leaf.fieldId),
    type: null as string | null,
    node: field,
  };
  state.fields.push(record);
  if (checkPart(field, 'type', FIELD_TYPES, path, state.errors) !== 'ok') {
    return;
  }
  const type = field.type as string;
  record.type = type;
  const extra: string[] = [];
  switch (type) {
    case 'text':
      extra.push('maxLength', 'format');
      break;
    case 'number':
      extra.push('min', 'max', 'decimals');
      break;
    case 'pick_list':
      extra.push('options', 'limitBy');
      break;
    case 'date':
      extra.push('notFuture');
      break;
    default:
      break;
  }
  leaf.checkKeys(field, [...FIELD_KEYS, ...extra], path, state.errors);
  checkId(field, leaf.fieldId, path, state.errors);
  checkLeaf(field, 'section', leaf.otherId, path, state.errors);
  checkLocalText(field.label, childPath(path, 'label'), LIMITS.labelLength, state.errors);
  if (field.help !== undefined) {
    checkLocalText(field.help, childPath(path, 'help'), LIMITS.helpLength, state.errors);
  }
  checkBoolean(field, 'required', path, state.errors);
  checkOptionalCondition(field, 'showIf', path, state);
  switch (type) {
    case 'text':
      checkLeaf(field, 'maxLength', leaf.maxLength, path, state.errors);
      checkFormat(field, path, state.errors);
      break;
    case 'number':
      checkNumberRange(field, path, state.errors);
      break;
    case 'pick_list':
      checkOptions(field, path, state);
      if (field.limitBy !== undefined) {
        checkLeaf(field, 'limitBy', leaf.fieldId, path, state.errors);
      }
      break;
    case 'date':
      if (field.notFuture !== undefined) {
        checkBoolean(field, 'notFuture', path, state.errors);
      }
      break;
    default:
      break;
  }
}

function checkFields(form: SnapObject, state: SchemaState): void {
  const list = asList(form.fields, 'form.fields', state.errors, 1, LIMITS.fields);
  list?.forEach((entry, index) => {
    checkField(entry, index, state);
  });
}

function checkCrossFieldRules(form: SnapObject, state: SchemaState): void {
  const path = 'form.crossFieldRules';
  const list = asList(form.crossFieldRules, path, state.errors, 0, MAX_LIST);
  list?.forEach((entry, index) => {
    const at = indexPath(path, index);
    const rule = asObject(entry, at, state.errors);
    if (rule === null) {
      return;
    }
    if (checkPart(rule, 'op', COMPARE_OPS, at, state.errors) === 'unknown') {
      return;
    }
    leaf.checkKeys(rule, CROSS_KEYS, at, state.errors);
    checkId(rule, leaf.otherId, at, state.errors);
    checkLeaf(rule, 'left', leaf.fieldId, at, state.errors);
    checkLeaf(rule, 'right', leaf.fieldId, at, state.errors);
    if (rule.offset !== undefined) {
      checkLeaf(rule, 'offset', leaf.offset, at, state.errors);
    }
  });
}

function checkForm(root: SnapObject, state: SchemaState): void {
  const form = asObject(root.form, 'form', state.errors);
  if (form === null) {
    return;
  }
  leaf.checkKeys(form, FORM_KEYS, 'form', state.errors);
  checkSections(form, state);
  checkFields(form, state);
  checkCrossFieldRules(form, state);
}

/** The check of an eligibility rule is 1 leaf condition, and not `is_set`. */
function checkRuleCheck(rule: SnapObject, path: string, state: SchemaState): void {
  const at = childPath(path, 'check');
  const check = rule.check;
  if (check === undefined) {
    state.errors.add(at, 'invalid_value');
    return;
  }
  checkCondition(check, at, state);
  if (
    isSnapObject(check) &&
    typeof check.op === 'string' &&
    ['all', 'any', 'not', 'is_set'].includes(check.op)
  ) {
    state.errors.add(at, 'invalid_value');
  }
}

function checkEligibility(root: SnapObject, state: SchemaState): void {
  const eligibility = asObject(root.eligibility, 'eligibility', state.errors);
  if (eligibility === null) {
    return;
  }
  leaf.checkKeys(eligibility, ['rules'], 'eligibility', state.errors);
  const path = 'eligibility.rules';
  const list = asList(eligibility.rules, path, state.errors, 0, MAX_LIST);
  list?.forEach((entry, index) => {
    const at = indexPath(path, index);
    const rule = asObject(entry, at, state.errors);
    if (rule === null) {
      return;
    }
    if (checkPart(rule, 'kind', ['condition'], at, state.errors) === 'unknown') {
      return;
    }
    leaf.checkKeys(rule, RULE_KEYS, at, state.errors);
    checkId(rule, leaf.otherId, at, state.errors, ENGINE_RULE_IDS);
    checkOptionalCondition(rule, 'when', at, state);
    checkRuleCheck(rule, at, state);
  });
}

function checkServiceLength(band: SnapObject, path: string, errors: ErrorList): void {
  const at = childPath(path, 'minService');
  const service = asObject(band.minService, at, errors);
  if (service === null) {
    return;
  }
  leaf.checkKeys(service, SERVICE_KEYS, at, errors);
  checkLeaf(service, 'years', leaf.serviceYears, at, errors);
  // Owner decision O4 (2026-12-08, R1-10 PR #36): the service limit is whole years. The engine does
  // not read the months and the days of the service, so the limit has 0 months and 0 days.
  checkLeaf(service, 'months', leaf.zero, at, errors);
  checkLeaf(service, 'days', leaf.zero, at, errors);
}

function checkServiceFields(band: SnapObject, path: string, errors: ErrorList): void {
  const at = childPath(path, 'serviceFields');
  const fields = asObject(band.serviceFields, at, errors);
  if (fields === null) {
    return;
  }
  leaf.checkKeys(fields, SERVICE_KEYS, at, errors);
  for (const key of SERVICE_KEYS) {
    checkLeaf(fields, key, leaf.fieldId, at, errors);
  }
}

function checkBand(entry: Snap | undefined, path: string, state: SchemaState): void {
  const band = asObject(entry, path, state.errors);
  if (band === null) {
    return;
  }
  const errors = state.errors;
  leaf.checkKeys(band, BAND_KEYS, path, errors);
  checkId(band, leaf.otherId, path, errors);
  checkOptionalCondition(band, 'when', path, state);
  checkLeaf(band, 'minYears', leaf.years, path, errors);
  checkLeaf(band, 'maxYears', leaf.years, path, errors);
  const { minYears, maxYears } = band;
  if (leaf.isValid(leaf.years, minYears) && leaf.isValid(leaf.years, maxYears)) {
    if ((minYears as number) > (maxYears as number)) {
      errors.add(childPath(path, 'minYears'), 'invalid_value');
    }
  }
  if (band.minService !== undefined) {
    checkServiceLength(band, path, errors);
  }
  if (band.minAgeAfterService !== undefined) {
    checkLeaf(band, 'minAgeAfterService', leaf.years, path, errors);
  }
  if (
    band.minService !== undefined ||
    band.minAgeAfterService !== undefined ||
    band.serviceFields !== undefined
  ) {
    checkServiceFields(band, path, errors);
  }
}

function checkReferenceDate(age: SnapObject, errors: ErrorList): void {
  const value = age.referenceDate;
  const at = 'age.referenceDate';
  if (value === undefined) {
    errors.add(at, 'invalid_value');
    return;
  }
  if (value === INVALID) {
    return;
  }
  const date = parseIsoDate(value);
  if (date === null || date.y < MIN_REFERENCE_YEAR || date.y > MAX_REFERENCE_YEAR) {
    errors.add(at, 'invalid_date');
  }
}

function checkAge(root: SnapObject, state: SchemaState): void {
  if (root.age === undefined) {
    return;
  }
  const age = asObject(root.age, 'age', state.errors);
  if (age === null) {
    return;
  }
  leaf.checkKeys(age, AGE_KEYS, 'age', state.errors);
  checkLeaf(age, 'birthDateField', leaf.fieldId, 'age', state.errors);
  checkReferenceDate(age, state.errors);
  const list = asList(age.bands, 'age.bands', state.errors, 1, MAX_LIST);
  list?.forEach((entry, index) => {
    checkBand(entry, indexPath('age.bands', index), state);
  });
}

function checkChannels(row: SnapObject, path: string, errors: ErrorList): void {
  const at = childPath(path, 'channels');
  const channels = asObject(row.channels, at, errors);
  if (channels === null) {
    return;
  }
  const keys = Object.keys(channels);
  if (keys.length === 0) {
    errors.add(at, 'invalid_value');
    return;
  }
  if (keys.length > MAX_CHANNELS) {
    errors.add(at, 'too_large', { max: MAX_CHANNELS });
    return;
  }
  for (const key of keys) {
    const keyAt = keyPath(at, key);
    if (!leaf.isValid(leaf.channelCode, key)) {
      errors.add(keyAt, 'invalid_value');
      continue;
    }
    if (RESERVED_NAMES.includes(key)) {
      errors.add(keyAt, 'reserved_id', { id: key });
    }
    if (!leaf.isValid(leaf.paise, channels[key]) && !isInvalid(channels[key])) {
      errors.add(keyAt, 'invalid_value');
    }
  }
}

function checkFee(root: SnapObject, state: SchemaState): void {
  const fee = asObject(root.fee, 'fee', state.errors);
  if (fee === null) {
    return;
  }
  leaf.checkKeys(fee, FEE_KEYS, 'fee', state.errors);
  const list = asList(fee.rows, 'fee.rows', state.errors, 1, MAX_LIST);
  list?.forEach((entry, index) => {
    const at = indexPath('fee.rows', index);
    const row = asObject(entry, at, state.errors);
    if (row === null) {
      return;
    }
    leaf.checkKeys(row, ROW_KEYS, at, state.errors);
    checkId(row, leaf.otherId, at, state.errors);
    checkOptionalCondition(row, 'when', at, state);
    checkLeaf(row, 'applicationFee', leaf.paise, at, state.errors);
    checkLeaf(row, 'processingCharge', leaf.paise, at, state.errors);
    checkChannels(row, at, state.errors);
  });
}

/** Checks the content types of a document: 1 to 2 entries of the allowed list, no repeat. */
function checkDocumentTypes(document: SnapObject, at: string, errors: ErrorList): void {
  const node = document.contentTypes;
  const path = childPath(at, 'contentTypes');
  if (node === undefined || isInvalid(node)) {
    return;
  }
  if (!Array.isArray(node)) {
    errors.add(path, node === TOO_LARGE ? 'too_large' : 'invalid_value');
    return;
  }
  if (node.length === 0) {
    errors.add(path, 'below_min', { min: 1 });
    return;
  }
  const allowed: readonly string[] = UPLOAD_LIMITS.documentTypes;
  node.forEach((entry, index) => {
    const entryAt = indexPath(path, index);
    if (typeof entry !== 'string') {
      if (!isInvalid(entry)) {
        errors.add(entryAt, 'invalid_value');
      }
    } else if (!allowed.includes(entry)) {
      errors.add(entryAt, 'not_in_list', { allowed: [...allowed] });
    } else if (node.indexOf(entry) !== index) {
      errors.add(entryAt, 'duplicate');
    }
  });
}

/** The size limit in KB at `key` of a document, or `null` with an error (or when it is absent). */
function checkDocumentKb(
  document: SnapObject,
  key: 'minKb' | 'maxKb',
  at: string,
  errors: ErrorList,
): number | null {
  const value = document[key];
  const path = childPath(at, key);
  if (value === undefined || isInvalid(value)) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    errors.add(path, 'invalid_value');
    return null;
  }
  if (value < UPLOAD_LIMITS.minKb) {
    errors.add(path, 'below_min', { min: UPLOAD_LIMITS.minKb });
    return null;
  }
  if (value > UPLOAD_LIMITS.maxKb) {
    errors.add(path, 'above_max', { max: UPLOAD_LIMITS.maxKb });
    return null;
  }
  return value;
}

/** Checks the file limits of a document: types, minimum and maximum size in KB. */
function checkDocumentLimits(document: SnapObject, at: string, errors: ErrorList): void {
  checkDocumentTypes(document, at, errors);
  const min = checkDocumentKb(document, 'minKb', at, errors);
  const max = checkDocumentKb(document, 'maxKb', at, errors);
  if (min !== null && max !== null && min > max) {
    errors.add(at, 'min_above_max');
  }
}

/** R1-153: the structure of `details`: a list of 1 or more field ids. */
function checkDocumentDetails(document: SnapObject, at: string, errors: ErrorList): void {
  if (document.details === undefined) {
    return;
  }
  const path = childPath(at, 'details');
  asList(document.details, path, errors, 1, MAX_LIST)?.forEach((entry, index) => {
    if (!isInvalid(entry) && !leaf.isValid(leaf.fieldId, entry)) {
      errors.add(indexPath(path, index), 'invalid_value');
    }
  });
}

/** R1-169: the structure of `note`: a condition and a text. */
function checkDocumentNote(document: SnapObject, at: string, state: SchemaState): void {
  if (document.note === undefined) {
    return;
  }
  const path = childPath(at, 'note');
  const note = asObject(document.note, path, state.errors);
  if (note === null) {
    return;
  }
  leaf.checkKeys(note, NOTE_KEYS, path, state.errors);
  if (note.when === undefined) {
    state.errors.add(childPath(path, 'when'), 'missing');
  } else {
    checkCondition(note.when, childPath(path, 'when'), state);
  }
  checkLocalText(note.text, childPath(path, 'text'), LIMITS.helpLength, state.errors);
}

function checkDocuments(root: SnapObject, state: SchemaState): void {
  const list = asList(root.documents, 'documents', state.errors, 0, MAX_LIST);
  list?.forEach((entry, index) => {
    const at = indexPath('documents', index);
    const document = asObject(entry, at, state.errors);
    if (document === null) {
      return;
    }
    leaf.checkKeys(document, DOCUMENT_KEYS, at, state.errors);
    checkId(document, leaf.otherId, at, state.errors);
    checkLocalText(document.label, childPath(at, 'label'), LIMITS.labelLength, state.errors);
    if (document.caption !== undefined) {
      checkLocalText(document.caption, childPath(at, 'caption'), LIMITS.helpLength, state.errors);
    }
    checkDocumentNote(document, at, state);
    checkOptionalCondition(document, 'requiredIf', at, state);
    checkDocumentLimits(document, at, state.errors);
    checkDocumentDetails(document, at, state.errors);
  });
}

/**
 * Checks 1 code list of an area: a list of 0 to 200 texts with no repeat. A code is any JSON text;
 * the drive loader checks it against the masters. Gives the number of codes, or `null` when the
 * list has a fault.
 */
function checkAreaList(
  area: SnapObject,
  key: string,
  path: string,
  errors: ErrorList,
): number | null {
  const at = childPath(path, key);
  const list = asList(area[key], at, errors, 0, MAX_LIST);
  if (list === null) {
    return null;
  }
  let fault = false;
  const seen = new Set<string>();
  for (const [index, entry] of list.entries()) {
    const entryAt = indexPath(at, index);
    if (typeof entry !== 'string') {
      if (!isInvalid(entry)) {
        errors.add(entryAt, 'invalid_value');
      }
      fault = true;
    } else if (seen.has(entry)) {
      errors.add(entryAt, 'duplicate');
      fault = true;
    } else {
      seen.add(entry);
    }
  }
  return fault ? null : list.length;
}

/** R1-87 planner decision P1: the structure of the optional list `profileAreas`. */
function checkProfileAreas(root: SnapObject, state: SchemaState): void {
  if (root.profileAreas === undefined) {
    return;
  }
  const list = asList(root.profileAreas, 'profileAreas', state.errors, 0, MAX_LIST);
  list?.forEach((entry, index) => {
    const at = indexPath('profileAreas', index);
    const area = asObject(entry, at, state.errors);
    if (area === null) {
      return;
    }
    leaf.checkKeys(area, AREA_KEYS, at, state.errors);
    checkLeaf(area, 'field', leaf.fieldId, at, state.errors);
    const sizes = AREA_LISTS.map((key) => checkAreaList(area, key, at, state.errors));
    if (sizes.every((size) => size === 0)) {
      state.errors.add(at, 'empty_area');
    }
  });
}

function checkRoot(root: SnapObject, state: SchemaState): void {
  leaf.checkKeys(root, ROOT_KEYS, '', state.errors);
  if (root.schemaVersion !== 1 && root.schemaVersion !== INVALID) {
    state.errors.add('schemaVersion', 'invalid_value');
  }
  checkLeaf(root, 'version', leaf.versionText, '', state.errors);
  checkForm(root, state);
  checkEligibility(root, state);
  checkAge(root, state);
  checkFee(root, state);
  checkDocuments(root, state);
  checkProfileAreas(root, state);
}

/** Freezes the copy in one loop with a stack. */
function deepFreeze(root: object): void {
  const stack: object[] = [root];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    Object.freeze(node);
    for (const child of Object.values(node) as unknown[]) {
      if (typeof child === 'object' && child !== null && !Object.isFrozen(child)) {
        stack.push(child);
      }
    }
  }
}

/**
 * Gives 1 `too_deep` for each place where the copy stopped at the depth limit, and drops the other
 * errors: the input is refused as a whole. A condition that is too deep has its own `too_deep`
 * above this place.
 */
function reportDeep(deep: readonly string[], errors: ErrorList): void {
  if (deep.length === 0) {
    return;
  }
  errors.keepOnly('too_deep');
  for (const path of deep) {
    if (!errors.hasCodeAtOrAbove('too_deep', path)) {
      errors.add(path, 'too_deep', { max: LIMITS.copyDepth });
    }
  }
}

/**
 * Checks the structure of a configuration and makes a clean, frozen copy. The input is never
 * changed and never run. The function never throws.
 */
export function parseRuleConfig(input: unknown): ParseResult {
  try {
    const errors = new ErrorList();
    const deep: string[] = [];
    const copy = snapshot(input, errors, '', deep);
    const state: SchemaState = { errors, conditionCount: 0, conditions: [], fields: [] };
    const root = asObject(copy, '', errors);
    if (root !== null) {
      checkRoot(root, state);
      checkReferences(root, state);
    }
    reportDeep(deep, errors);
    if (errors.size > 0) {
      return { ok: false, errors: errors.sorted() };
    }
    Object.defineProperty(copy, CONFIG_MARK, { value: true, enumerable: false });
    deepFreeze(copy as object);
    return { ok: true, config: copy as unknown as RuleConfig };
  } catch {
    return { ok: false, errors: [{ path: '', code: 'invalid_value', params: {} }] };
  }
}
