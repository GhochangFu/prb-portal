import {
  APPLICATION_PDF_TEMPLATE_CODES,
  DRIVE_CODE_PATTERN,
  DRIVE_LIMITS,
  PDF_LINES_TEMPLATE_CODES,
} from './limits.js';
import { childPath, echo, keyPath } from './errors.js';
import type { ErrorList } from './errors.js';
import { isIsoDate, parseIstDateTime } from './datetime.js';
import type { Json } from './json.js';
import { checkPdf } from './pdf.js';
import { checkPreview } from './preview.js';
import { checkSeats } from './seat-matrix.js';
import { checkUploads } from './uploads.js';
import type { CategoryChange, DriveFacts, EditWindowFacts, ObcForm, UploadFacts } from './types.js';

export type JsonObject = { [key: string]: Json };

/** The folder and the version of the file name `<folder>/v<n>.json`. */
export interface FileName {
  folder: string;
  version: number;
}

/** The facts that passed their checks. A value is `null` when it has an error. */
export interface CheckedFacts {
  driveCode: string | null;
  version: number | null;
  esahaj: { enabled: boolean | null; chargePaise: number | null } | null;
  /** The upload limits, or `null` when the key `uploads` has an error. */
  uploads: UploadFacts | null;
  /** R1-89: the OBC form of the seat matrix for the link check, or `null` (see `checkSeats`). */
  seatObcForm: ObcForm | null;
  facts: DriveFacts | null;
}

const ROOT_KEYS = [
  'formatVersion',
  'driveCode',
  'version',
  'names',
  'advertisementNo',
  'opensAt',
  'closesAt',
  'editWindow',
  'ageReferenceDate',
  'esahaj',
  'uploads',
  'posts',
  'seatMatrix',
  'previewChecklist',
  'declaration',
  'templates',
  'formTitle',
  'pdf',
  'rules',
];
const NAME_KEYS = ['en', 'bn'];
const EDIT_WINDOW_KEYS = ['opensAt', 'closesAt', 'maxEdits', 'fields', 'categoryChanges'];
// The keys of 1 category change. Written as object keys: the bundle test (TC-R1-10-37) reads a
// quoted text after the word `from` as an import.
const CATEGORY_CHANGE_KEYS = Object.keys({ from: null, to: null });
const ESAHAJ_KEYS = ['enabled', 'chargePaise'];
const TEMPLATE_KEYS = ['applicationPdf'];
const FORM_TITLE_KEYS = ['en'];
const SUPPORTED_FORMATS = [1];
const MAX_CHARGE = 100_000_000;
const ADVERTISEMENT_CHARACTERS = /^[A-Za-z0-9/._-]+$/;

interface IstValue {
  text: string;
  instant: string;
  epochSeconds: number;
}

export function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isIntegerIn(value: Json | undefined, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** The number of Unicode code points of a well-formed text. */
export function codePoints(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit < 0xdc00 || unit > 0xdfff) {
      count += 1;
    }
  }
  return count;
}

/** A key that the format does not know gives `unknown_key` (a key of more than 64 units: 1 at the node). */
export function checkKeys(
  node: JsonObject,
  allowed: readonly string[],
  path: string,
  errors: ErrorList,
): void {
  let longKey = false;
  for (const key of Object.keys(node)) {
    if (allowed.includes(key)) {
      continue;
    }
    if (echo(key) === undefined) {
      longKey = true;
    } else {
      errors.add(keyPath(path, key), 'unknown_key');
    }
  }
  if (longKey) {
    errors.add(path, 'unknown_key');
  }
}

/** The value of a required key, or `undefined` with the error `missing`. */
export function required(
  node: JsonObject,
  key: string,
  path: string,
  errors: ErrorList,
): Json | undefined {
  const value = node[key];
  if (value === undefined) {
    errors.add(childPath(path, key), 'missing');
  }
  return value;
}

export function checkFormatVersion(root: JsonObject, errors: ErrorList): void {
  const value = required(root, 'formatVersion', '', errors);
  if (value === undefined || value === 1) {
    return;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value > 1) {
    errors.add('formatVersion', 'unsupported_format_version', { supported: SUPPORTED_FORMATS });
  } else {
    errors.add('formatVersion', 'invalid_value');
  }
}

function checkDriveCode(
  root: JsonObject,
  fileName: FileName | null,
  errors: ErrorList,
): string | null {
  const value = required(root, 'driveCode', '', errors);
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !DRIVE_CODE_PATTERN.test(value)) {
    errors.add('driveCode', 'invalid_value');
    return null;
  }
  if (fileName !== null && value !== fileName.folder) {
    const expected = echo(fileName.folder);
    errors.add('driveCode', 'file_name_mismatch', expected === undefined ? {} : { expected });
    return null;
  }
  return value;
}

function checkVersion(
  root: JsonObject,
  fileName: FileName | null,
  errors: ErrorList,
): number | null {
  const value = required(root, 'version', '', errors);
  if (value === undefined) {
    return null;
  }
  if (!isIntegerIn(value, 1, DRIVE_LIMITS.maxVersion)) {
    errors.add('version', 'invalid_value');
    return null;
  }
  if (fileName !== null && value !== fileName.version) {
    errors.add('version', 'file_name_mismatch', { expected: fileName.version });
    return null;
  }
  return value;
}

function checkName(names: JsonObject, key: string, path: string, errors: ErrorList): string | null {
  const value = required(names, key, path, errors);
  const at = childPath(path, key);
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    errors.add(at, 'invalid_value');
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    errors.add(at, 'missing_label');
    return null;
  }
  if (trimmed !== value) {
    errors.add(at, 'invalid_value');
    return null;
  }
  const max = DRIVE_LIMITS.nameLength;
  if (value.length > 2 * max || codePoints(value) > max) {
    errors.add(at, 'too_long', { max });
    return null;
  }
  return value;
}

/**
 * The key `names` (`en` and `bn`) of a node. `parent` is the path of the node that holds the key
 * `names` ('' for the root).
 */
export function checkNames(
  node: JsonObject,
  parent: string,
  errors: ErrorList,
): { en: string; bn: string } | null {
  const value = required(node, 'names', parent, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(parent, 'names');
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  checkKeys(value, NAME_KEYS, at, errors);
  const en = checkName(value, 'en', at, errors);
  const bn = checkName(value, 'bn', at, errors);
  return en === null || bn === null ? null : { en, bn };
}

function checkAdvertisementNo(root: JsonObject, errors: ErrorList): string | null {
  const value = required(root, 'advertisementNo', '', errors);
  if (value === undefined) {
    return null;
  }
  const max = DRIVE_LIMITS.advertisementNoLength;
  if (typeof value !== 'string' || !ADVERTISEMENT_CHARACTERS.test(value)) {
    errors.add('advertisementNo', 'invalid_value');
    return null;
  }
  if (value.length > max) {
    errors.add('advertisementNo', 'too_long', { max });
    return null;
  }
  return value;
}

function checkDateTime(
  node: JsonObject,
  key: string,
  path: string,
  errors: ErrorList,
): IstValue | null {
  const value = required(node, key, path, errors);
  if (value === undefined) {
    return null;
  }
  const parsed = parseIstDateTime(value);
  if (!parsed.ok) {
    errors.add(childPath(path, key), parsed.code);
    return null;
  }
  return { text: value as string, instant: parsed.instant, epochSeconds: parsed.epochSeconds };
}

/** True when `later` is after `earlier`. True when 1 of them has an error (no relation check). */
function isAfter(later: IstValue | null, earlier: IstValue | null): boolean {
  return later === null || earlier === null || later.epochSeconds > earlier.epochSeconds;
}

/**
 * A list of 1 or more texts (R1-22 `editWindow.fields`, the `to` of a category change). Absent:
 * `[]` when `optional`. `undefined` when it has an error. The meaning of each text is checked
 * after the rules (`checkEditFields` of the loader).
 */
function checkTextList(
  value: Json | undefined,
  path: string,
  errors: ErrorList,
  optional: boolean,
): string[] | undefined {
  if (value === undefined) {
    if (optional) {
      return [];
    }
    errors.add(path, 'missing');
    return undefined;
  }
  if (!Array.isArray(value)) {
    errors.add(path, 'invalid_value');
    return undefined;
  }
  if (value.length === 0) {
    errors.add(path, 'empty_list');
    return undefined;
  }
  const before = errors.size;
  value.forEach((entry, index) => {
    if (typeof entry !== 'string') {
      errors.add(`${path}[${String(index)}]`, 'invalid_value');
    }
  });
  return errors.size === before ? (value as string[]) : undefined;
}

/** R1-22: the shape of `editWindow.categoryChanges`. `undefined` when it has an error. */
function checkCategoryChanges(
  value: Json | undefined,
  errors: ErrorList,
): CategoryChange[] | undefined {
  const path = 'editWindow.categoryChanges';
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    errors.add(path, 'invalid_value');
    return undefined;
  }
  if (value.length === 0) {
    errors.add(path, 'empty_list');
    return undefined;
  }
  const out: CategoryChange[] = [];
  const before = errors.size;
  value.forEach((entry, index) => {
    const at = `${path}[${String(index)}]`;
    if (!isObject(entry)) {
      errors.add(at, 'invalid_value');
      return;
    }
    checkKeys(entry, CATEGORY_CHANGE_KEYS, at, errors);
    const from = entry.from;
    if (from === undefined) {
      errors.add(`${at}.from`, 'missing');
    } else if (typeof from !== 'string') {
      errors.add(`${at}.from`, 'invalid_value');
    }
    const to = checkTextList(entry.to, childPath(at, 'to'), errors, false);
    if (typeof from === 'string' && to !== undefined) {
      out.push({ from, to });
    }
  });
  return errors.size === before ? out : undefined;
}

/** The edit window: `null` when the file has none, `undefined` when it has an error. */
function checkEditWindow(
  root: JsonObject,
  closesAt: IstValue | null,
  errors: ErrorList,
): EditWindowFacts | null | undefined {
  const value = root.editWindow;
  if (value === undefined) {
    return null;
  }
  if (!isObject(value)) {
    errors.add('editWindow', 'invalid_value');
    return undefined;
  }
  checkKeys(value, EDIT_WINDOW_KEYS, 'editWindow', errors);
  const opens = checkDateTime(value, 'opensAt', 'editWindow', errors);
  const closes = checkDateTime(value, 'closesAt', 'editWindow', errors);
  const maxEdits = required(value, 'maxEdits', 'editWindow', errors);
  const fields = checkTextList(value.fields, 'editWindow.fields', errors, true);
  const categoryChanges = checkCategoryChanges(value.categoryChanges, errors);
  let valid = opens !== null && closes !== null;
  if (maxEdits !== undefined && !isIntegerIn(maxEdits, 1, DRIVE_LIMITS.maxEdits)) {
    errors.add('editWindow.maxEdits', 'invalid_value');
    valid = false;
  }
  if (!isAfter(opens, closesAt)) {
    errors.add('editWindow.opensAt', 'edit_before_close');
    valid = false;
  }
  if (!isAfter(closes, opens)) {
    errors.add('editWindow.closesAt', 'closes_before_opens');
    valid = false;
  }
  if (
    !valid ||
    opens === null ||
    closes === null ||
    typeof maxEdits !== 'number' ||
    fields === undefined ||
    categoryChanges === undefined
  ) {
    return undefined;
  }
  return {
    opensAt: opens.text,
    closesAt: closes.text,
    opensAtInstant: opens.instant,
    closesAtInstant: closes.instant,
    maxEdits,
    fields,
    categoryChanges,
  };
}

function checkAgeReferenceDate(root: JsonObject, errors: ErrorList): string | null {
  const value = required(root, 'ageReferenceDate', '', errors);
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    errors.add('ageReferenceDate', 'invalid_value');
    return null;
  }
  if (!isIsoDate(value)) {
    errors.add('ageReferenceDate', 'invalid_date');
    return null;
  }
  const rules = root.rules;
  const age = isObject(rules) ? rules.age : undefined;
  const rulesDate = isObject(age) ? age.referenceDate : undefined;
  if (typeof rulesDate === 'string' && rulesDate !== value) {
    const shown = echo(rulesDate);
    errors.add(
      'ageReferenceDate',
      'reference_date_mismatch',
      shown === undefined ? {} : { rules: shown },
    );
    return null;
  }
  return value;
}

function checkEsahaj(
  root: JsonObject,
  errors: ErrorList,
): { enabled: boolean | null; chargePaise: number | null } | null {
  const value = required(root, 'esahaj', '', errors);
  if (value === undefined) {
    return null;
  }
  if (!isObject(value)) {
    errors.add('esahaj', 'invalid_value');
    return null;
  }
  checkKeys(value, ESAHAJ_KEYS, 'esahaj', errors);
  let enabled: boolean | null = null;
  let chargePaise: number | null = null;
  const enabledValue = required(value, 'enabled', 'esahaj', errors);
  if (typeof enabledValue === 'boolean') {
    enabled = enabledValue;
  } else if (enabledValue !== undefined) {
    errors.add('esahaj.enabled', 'invalid_value');
  }
  const charge = required(value, 'chargePaise', 'esahaj', errors);
  if (isIntegerIn(charge, 0, MAX_CHARGE)) {
    chargePaise = charge;
  } else if (charge !== undefined) {
    errors.add('esahaj.chargePaise', 'invalid_value');
  }
  return { enabled, chargePaise };
}

/** The key `templates` (R1-17 L4): `null` when it is absent, `undefined` when it has an error. */
function checkTemplates(
  root: JsonObject,
  errors: ErrorList,
): { applicationPdf?: string } | null | undefined {
  const value = root.templates;
  if (value === undefined) {
    return null;
  }
  if (!isObject(value)) {
    errors.add('templates', 'invalid_value');
    return undefined;
  }
  const before = errors.size;
  checkKeys(value, TEMPLATE_KEYS, 'templates', errors);
  const templates: { applicationPdf?: string } = {};
  const code = value.applicationPdf;
  if (typeof code === 'string') {
    if ((APPLICATION_PDF_TEMPLATE_CODES as readonly string[]).includes(code)) {
      templates.applicationPdf = code;
    } else {
      errors.add('templates.applicationPdf', 'unknown_template');
    }
  } else if (code !== undefined) {
    errors.add('templates.applicationPdf', 'invalid_value');
  }
  return errors.size === before ? templates : undefined;
}

/**
 * The key `formTitle` (R1-76 planner decision P3): the title of the legacy application form.
 * `null` when the key is absent, `undefined` when it has an error.
 */
function checkFormTitle(root: JsonObject, errors: ErrorList): { en: string } | null | undefined {
  const value = root.formTitle;
  if (value === undefined) {
    return null;
  }
  if (!isObject(value)) {
    errors.add('formTitle', 'invalid_value');
    return undefined;
  }
  const before = errors.size;
  checkKeys(value, FORM_TITLE_KEYS, 'formTitle', errors);
  const en = required(value, 'en', 'formTitle', errors);
  if (en === undefined) {
    return undefined;
  }
  const max = DRIVE_LIMITS.formTitleLength;
  if (typeof en !== 'string' || en === '' || en.trim() !== en) {
    errors.add('formTitle.en', 'invalid_value');
  } else if (en.length > 2 * max || codePoints(en) > max) {
    errors.add('formTitle.en', 'too_long', { max });
  }
  return errors.size === before && typeof en === 'string' ? { en } : undefined;
}

/**
 * Checks the facts of a configuration (each key of the root except the content of `rules`).
 * `fileName` is `null` for a recorded version (no file name check).
 */
export function checkFacts(
  root: JsonObject,
  fileName: FileName | null,
  errors: ErrorList,
): CheckedFacts {
  checkKeys(root, ROOT_KEYS, '', errors);
  checkFormatVersion(root, errors);
  const driveCode = checkDriveCode(root, fileName, errors);
  const version = checkVersion(root, fileName, errors);
  const names = checkNames(root, '', errors);
  const advertisementNo = checkAdvertisementNo(root, errors);
  const opensAt = checkDateTime(root, 'opensAt', '', errors);
  const closesAt = checkDateTime(root, 'closesAt', '', errors);
  if (!isAfter(closesAt, opensAt)) {
    errors.add('closesAt', 'closes_before_opens');
  }
  const editWindow = checkEditWindow(root, closesAt, errors);
  const ageReferenceDate = checkAgeReferenceDate(root, errors);
  const esahaj = checkEsahaj(root, errors);
  const uploads = checkUploads(root, errors);
  const seats = checkSeats(root, errors);
  const preview = checkPreview(root, errors);
  const templates = checkTemplates(root, errors);
  const formTitle = checkFormTitle(root, errors);
  const pdf = checkPdf(root, errors);
  // R1-88 (planner decision P4): the lines print only in the legacy layout. No check when the key
  // `templates` has an error (1 error for 1 fault).
  if (
    pdf !== null &&
    pdf !== undefined &&
    templates !== undefined &&
    !(PDF_LINES_TEMPLATE_CODES as readonly (string | undefined)[]).includes(
      templates?.applicationPdf,
    )
  ) {
    errors.add('pdf', 'needs_legacy_template');
  }
  if (root.rules === undefined) {
    errors.add('rules', 'missing');
  }
  const enabled = esahaj?.enabled ?? null;
  const chargePaise = esahaj?.chargePaise ?? null;
  if (
    errors.size > 0 ||
    driveCode === null ||
    version === null ||
    names === null ||
    advertisementNo === null ||
    opensAt === null ||
    closesAt === null ||
    editWindow === undefined ||
    ageReferenceDate === null ||
    enabled === null ||
    chargePaise === null ||
    uploads === null
  ) {
    return { driveCode, version, esahaj, uploads, seatObcForm: seats.obcForm, facts: null };
  }
  const facts: DriveFacts = {
    formatVersion: 1,
    driveCode,
    version,
    names,
    advertisementNo,
    opensAt: opensAt.text,
    closesAt: closesAt.text,
    opensAtInstant: opensAt.instant,
    closesAtInstant: closesAt.instant,
    editWindow,
    ageReferenceDate,
    esahaj: { enabled, chargePaise },
    uploads,
    posts: seats.posts,
    seatMatrix: seats.seatMatrix,
    previewChecklist: preview.previewChecklist,
    declaration: preview.declaration,
  };
  if (templates !== null && templates !== undefined) {
    facts.templates = templates;
  }
  if (formTitle !== null && formTitle !== undefined) {
    facts.formTitle = formTitle;
  }
<<<<<<< HEAD
  if (pdf !== null && pdf !== undefined) {
    facts.pdf = pdf;
  }
  return { driveCode, version, esahaj, uploads, facts };
=======
  return { driveCode, version, esahaj, uploads, seatObcForm: seats.obcForm, facts };
>>>>>>> origin/main
}
