import { MAX_LIST, parseRuleConfig } from '@prb/rules';
import type { Condition, FieldConfig, RuleConfig } from '@prb/rules';
import { canonicalText } from './canonical.js';
import { ErrorList, childPath, failure, keyPath, single } from './errors.js';
import { checkFacts, isObject } from './facts.js';
import type { CheckedFacts, FileName, JsonObject } from './facts.js';
import { decodeJsonFile, parseJsonObject } from './json-file.js';
import { parseJson } from './json.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import { sha256Hex } from './sha256.js';
import { encodeUtf8 } from './utf8.js';
import { DOCUMENT_SLOT_PREFIX, EDIT_PROFILE_FIELDS } from './edit-window.js';
import { checkLegacyLayout } from './legacy-layout.js';
import { checkDocumentTable, checkLegacyPages, printsDocuments } from './legacy-worst.js';
import { checkPdfFields } from './pdf.js';
import { PREVIEW_UPLOAD_IDS } from './preview.js';
import { OBC_FORM_OPTIONS, OBC_FORM_REFUSED_OPTIONS } from './seat-matrix.js';
import type {
  DriveConfigResult,
  DriveFacts,
  EditWindowFacts,
  ObcForm,
  UploadFacts,
} from './types.js';
import { documentUploadRule } from './uploads.js';
import { AREA_RESERVED_FIELDS, areaFieldsOf, checkAreaCodes } from './profile-areas.js';
import type { AreaCodes } from './profile-areas.js';

/** The options of a load (R1-87 planner decision P3). */
export interface LoadOptions {
  /** With the set, each code of `profileAreas` must be in it. With no set, no code is checked. */
  areaCodes?: AreaCodes;
  /**
   * R1-90: with `true`, a `pdf` block whose longest values cannot fit page 2 gives
   * `legacy_layout_overflow`. Only the upload and the publish set it (owner answer Q4 (b) of #122):
   * a version that is already stored always loads again.
   */
  layoutCheck?: boolean;
}

const FILE_NAME = /^v([1-9][0-9]{0,5})\.json$/;
const CHANNEL_KEYS = ['online', 'esahaj'];

/** The folder and the version of the last 2 segments of a path, or `null`. */
function fileNameOf(filePath: string): FileName | null {
  const segments = filePath.split(/[\\/]/);
  if (segments.length < 2) {
    return null;
  }
  const match = FILE_NAME.exec(segments[segments.length - 1] ?? '');
  if (match === null) {
    return null;
  }
  return { folder: segments[segments.length - 2] ?? '', version: Number(match[1]) };
}

/** Freezes a value and each object below it. */
function deepFreeze<T extends object>(root: T): T {
  const stack: object[] = [root];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    Object.freeze(node);
    for (const child of Object.values(node) as unknown[]) {
      if (typeof child === 'object' && child !== null && !Object.isFrozen(child)) {
        stack.push(child);
      }
    }
  }
  return root;
}

/** Each text value of the file must be in Unicode NFC. The loader does not change a text. */
export function checkNfc(value: Json, path: string, errors: ErrorList): void {
  if (typeof value === 'string') {
    if (value.normalize('NFC') !== value) {
      errors.add(path, 'not_nfc');
    }
  } else if (Array.isArray(value)) {
    value.forEach((entry, index) => {
      checkNfc(entry, `${path}[${String(index)}]`, errors);
    });
  } else if (isObject(value)) {
    for (const [key, entry] of Object.entries(value)) {
      checkNfc(entry, keyPath(path, key), errors);
    }
  }
}

/** The channels of each fee row: `online` is required; `esahaj` follows the e-Sahaj switch. */
function checkChannels(rules: JsonObject, checked: CheckedFacts, errors: ErrorList): void {
  const fee = rules.fee;
  const rows = isObject(fee) ? fee.rows : undefined;
  if (!Array.isArray(rows)) {
    return;
  }
  const enabled = checked.esahaj?.enabled ?? null;
  const charge = checked.esahaj?.chargePaise ?? null;
  rows.forEach((row, index) => {
    const channels = isObject(row) ? row.channels : undefined;
    if (!isObject(channels)) {
      return;
    }
    const at = `rules.fee.rows[${String(index)}].channels`;
    if (channels.online === undefined) {
      errors.add(childPath(at, 'online'), 'missing');
    }
    for (const key of Object.keys(channels)) {
      if (!CHANNEL_KEYS.includes(key)) {
        errors.add(keyPath(at, key), 'unknown_key');
      }
    }
    if (enabled === null || charge === null) {
      return;
    }
    const esahaj = channels.esahaj;
    if (!enabled) {
      if (esahaj !== undefined) {
        errors.add(childPath(at, 'esahaj'), 'esahaj_channel_mismatch');
      }
    } else if (esahaj === undefined) {
      errors.add(at, 'esahaj_channel_mismatch', { expected: charge });
    } else if (esahaj !== charge) {
      errors.add(childPath(at, 'esahaj'), 'esahaj_channel_mismatch', { expected: charge });
    }
  });
}

/**
 * The section IDs that the portal uses for its own steps: the uploads (`?section=uploads`), the
 * preview (`?section=preview`), the confirmation (`?section=submitted`) and the edit after the
 * submit (`?section=edit`, R1-22).
 */
const RESERVED_SECTION_IDS: readonly unknown[] = ['uploads', 'preview', 'submitted', 'edit'];

/** A form section cannot have a reserved section ID. */
function checkSectionIds(rules: JsonObject, errors: ErrorList): void {
  const form = rules.form;
  const sections = isObject(form) ? form.sections : undefined;
  if (!Array.isArray(sections)) {
    return;
  }
  sections.forEach((section, index) => {
    if (isObject(section) && RESERVED_SECTION_IDS.includes(section.id)) {
      errors.add(`rules.form.sections[${String(index)}].id`, 'reserved_id', {
        id: section.id,
      });
    }
  });
}

/**
 * A document with only 1 of `minKb` and `maxKb` is checked against the default of the file. The
 * rules package checks a document with both keys.
 */
function checkDocumentRanges(
  rules: RuleConfig | null,
  uploads: UploadFacts | null,
  errors: ErrorList,
): void {
  if (rules === null || uploads === null) {
    return;
  }
  rules.documents.forEach((document, index) => {
    if ((document.minKb === undefined) === (document.maxKb === undefined)) {
      return;
    }
    const rule = documentUploadRule(uploads, document);
    if (rule.minBytes > rule.maxBytes) {
      errors.add(`rules.documents[${String(index)}]`, 'min_above_max');
    }
  });
}

/** The field IDs that a condition reads. */
function conditionFields(condition: Condition, out: Set<string>): Set<string> {
  if ('field' in condition) {
    out.add(condition.field);
  } else if (Array.isArray(condition.of)) {
    for (const part of condition.of) {
      conditionFields(part, out);
    }
  } else {
    conditionFields(condition.of, out);
  }
  return out;
}

/** True when the ID is an upload slot (`photo`, `signature`, `document.<id>`), not a form field. */
function isUploadSlot(id: string): boolean {
  return (
    (PREVIEW_UPLOAD_IDS as readonly string[]).includes(id) || id.startsWith(DOCUMENT_SLOT_PREFIX)
  );
}

/** R1-22: the category pairs of the edit window against the options of the category field. */
function checkCategoryPairs(
  editWindow: EditWindowFacts,
  category: FieldConfig | undefined,
  errors: ErrorList,
): void {
  const path = 'editWindow.categoryChanges';
  const listed = category !== undefined && editWindow.fields.includes(category.id);
  if (editWindow.categoryChanges.length === 0) {
    // Deny by default (legacy MST_CategoryAllowedEdit): a listed category needs its pairs.
    if (listed) {
      errors.add(path, 'needs_pairs');
    }
    return;
  }
  if (!listed) {
    errors.add(path, 'needs_category');
    return;
  }
  const options = category.type === 'pick_list' ? category.options.map((o) => o.code) : [];
  const froms = new Set<string>();
  editWindow.categoryChanges.forEach((change, index) => {
    const at = `${path}[${String(index)}]`;
    if (!options.includes(change.from)) {
      errors.add(`${at}.from`, 'unknown_option');
    } else if (froms.has(change.from)) {
      errors.add(`${at}.from`, 'duplicate');
    }
    froms.add(change.from);
    const seen = new Set<string>();
    change.to.forEach((to, toIndex) => {
      const toPath = `${at}.to[${String(toIndex)}]`;
      if (!options.includes(to)) {
        errors.add(toPath, 'unknown_option');
      } else if (to === change.from) {
        errors.add(toPath, 'same_category');
      } else if (seen.has(to)) {
        errors.add(toPath, 'duplicate');
      }
      seen.add(to);
    });
  });
}

/**
 * R1-22 (planner decision P4): each entry of `editWindow.fields` is a form field, not an upload
 * slot, not an identity field (the birth date field of the rule `age`, the gender field) and not a
 * duplicate. A listed field that shows (`showIf`) another field needs that field in the list. The
 * category pairs need the category field in the list, and a listed category field needs its pairs.
 */
function checkEditFields(
  rules: RuleConfig | null,
  editWindow: EditWindowFacts | null,
  errors: ErrorList,
): void {
  if (rules === null || editWindow === null) {
    return;
  }
  const byId = new Map(rules.form.fields.map((field) => [field.id, field]));
  const identity = new Set<string>([EDIT_PROFILE_FIELDS.gender]);
  if (rules.age !== undefined) {
    identity.add(rules.age.birthDateField);
  }
  const areaFields = new Set(areaFieldsOf(rules));
  // The valid entries. A refused entry gives no second error (1 error for 1 fault).
  const listed = new Set<string>();
  editWindow.fields.forEach((id, index) => {
    const at = `editWindow.fields[${String(index)}]`;
    if (isUploadSlot(id)) {
      errors.add(at, 'upload_slot');
    } else if (!byId.has(id)) {
      errors.add(at, 'unknown_field');
    } else if (identity.has(id)) {
      errors.add(at, 'identity_field');
    } else if (areaFields.has(id)) {
      // R1-87 P7: the profile fills an area field; an edit cannot change it.
      errors.add(at, 'from_profile');
    } else if (listed.has(id)) {
      errors.add(at, 'duplicate');
    } else {
      listed.add(id);
    }
  });
  for (const field of rules.form.fields) {
    if (listed.has(field.id) || field.showIf === undefined) {
      continue;
    }
    const readers = conditionFields(field.showIf, new Set<string>());
    if ([...readers].some((id) => listed.has(id))) {
      errors.add('editWindow.fields', 'shows_unlisted_field', { field: field.id });
    }
  }
  checkCategoryPairs(editWindow, byId.get(EDIT_PROFILE_FIELDS.category), errors);
}

/**
 * R1-87 planner decision P5: an area field cannot be a field with another source (a profile field,
 * a claim field, or the birth date field of the rule `age`). Runs on the raw rules, so it also
 * runs when the rules package gives errors for the same field.
 */
function checkAreaReserved(rules: JsonObject, errors: ErrorList): void {
  const areas = rules.profileAreas;
  if (!Array.isArray(areas) || areas.length > MAX_LIST) {
    return;
  }
  const age = rules.age;
  const birthDateField = isObject(age) ? age.birthDateField : undefined;
  areas.forEach((area, index) => {
    const field = isObject(area) ? area.field : undefined;
    if (typeof field !== 'string') {
      return;
    }
    if (AREA_RESERVED_FIELDS.includes(field) || field === birthDateField) {
      errors.add(`rules.profileAreas[${String(index)}].field`, 'reserved_id', { id: field });
    }
  });
}

/**
 * R1-89: the OBC form of the seat matrix agrees with the option codes of the category field. The
 * single form needs the option `O` and refuses `A` and `B` (owner answer Q4 of #118); the split
 * form needs `A` and `B` (an extra `O` is valid). No category field, or a field that is not a
 * pick-list: no option (deny by default). Only the code counts, not the label. A list without a
 * needed code gets only `seat_obc_form_mismatch`; the refused codes are checked when each needed
 * code is there (1 error for 1 fault).
 */
function checkSeatObcForm(rules: RuleConfig | null, form: ObcForm | null, errors: ErrorList): void {
  if (rules === null || form === null) {
    return;
  }
  const field = rules.form.fields.find((entry) => entry.id === EDIT_PROFILE_FIELDS.category);
  const options = field?.type === 'pick_list' ? field.options.map((option) => option.code) : [];
  const needed = OBC_FORM_OPTIONS[form];
  if (!needed.every((code) => options.includes(code))) {
    errors.add('seatMatrix', 'seat_obc_form_mismatch', { options: [...needed] });
    return;
  }
  const refused: readonly string[] = OBC_FORM_REFUSED_OPTIONS[form];
  const found = refused.filter((code) => options.includes(code));
  if (found.length > 0) {
    errors.add('seatMatrix', 'seat_obc_option_refused', { options: found });
  }
}

/** Checks the rules with `@prb/rules` and with the rules of a drive. */
function checkRules(
  root: JsonObject,
  checked: CheckedFacts,
  errors: ErrorList,
  options: LoadOptions,
): RuleConfig | null {
  const rules = root.rules;
  if (rules === undefined) {
    return null;
  }
  if (!isObject(rules)) {
    errors.add('rules', 'invalid_value');
    return null;
  }
  const { driveCode, version } = checked;
  // `rules.version` is `<driveCode>.v<version>`: when the drive code or the version has an error,
  // the version text of the rules is not checked.
  const versionChecked = driveCode !== null && version !== null;
  const parsed = parseRuleConfig(rules);
  if (!parsed.ok) {
    for (const error of parsed.errors) {
      if (error.path === 'version' && !versionChecked) {
        continue;
      }
      errors.add(error.path === '' ? 'rules' : `rules.${error.path}`, error.code, error.params);
    }
  }
  if (rules.age === undefined) {
    errors.add('rules.age', 'missing');
  }
  if (versionChecked && typeof rules.version === 'string' && !errors.has('rules.version')) {
    const expected = `${driveCode}.v${String(version)}`;
    if (rules.version !== expected) {
      errors.add('rules.version', 'rules_version_mismatch', { expected });
    }
  }
  checkChannels(rules, checked, errors);
  checkSectionIds(rules, errors);
  checkAreaReserved(rules, errors);
  const config = parsed.ok ? parsed.config : null;
  if (config !== null && options.areaCodes !== undefined) {
    for (const error of checkAreaCodes(config, options.areaCodes)) {
      errors.add(error.path, error.code, error.params);
    }
  }
  checkDocumentRanges(config, checked.uploads, errors);
  checkEditFields(config, checked.facts?.editWindow ?? null, errors);
  checkPdfFields(config, checked.facts?.pdf ?? null, errors);
  if (config !== null && checked.facts !== null) {
    checkDocumentTable(config, checked.facts, errors);
  }
  checkSeatObcForm(config, checked.seatObcForm, errors);
  // R1-90: only at upload and at publish, and only a file with no other error (1 error for 1
  // fault): the worst page 2 needs valid lines, a valid declaration and the form fields.
  if (options.layoutCheck === true && errors.size === 0) {
    if (config !== null && checked.facts !== null && printsDocuments(config)) {
      // R1-153: 2 pages with the table of the documents.
      checkLegacyPages(config, checked.facts, errors);
    } else {
      checkLegacyLayout(
        config,
        checked.facts?.pdf ?? null,
        checked.facts?.declaration ?? null,
        errors,
      );
    }
  }
  return config;
}

/** Loads a JSON text after the checks of size, encoding and file name. */
function loadText(
  text: string,
  fileName: FileName | null,
  options: LoadOptions,
): DriveConfigResult {
  const parsed = parseJsonObject(text);
  if (!parsed.ok) {
    return parsed;
  }
  const errors = new ErrorList();
  // The rules and the facts come from the canonical text, so that the key order of each object is
  // the same for a file and for a recorded version.
  const canonical = canonicalText(parsed.root);
  const again = parseJson(canonical);
  if (!again.ok || !isObject(again.value)) {
    // Not reachable: the canonical text of a parsed object parses again. No silent fallback to the
    // text as written (gate finding of the owner review).
    errors.add('', 'invalid_value');
    return failure(errors);
  }
  const root = again.value;
  const checked = checkFacts(root, fileName, errors);
  const rules = checkRules(root, checked, errors, options);
  checkNfc(root, '', errors);
  const facts: DriveFacts | null = checked.facts;
  if (errors.size > 0 || facts === null || rules === null) {
    return failure(errors);
  }
  return {
    ok: true,
    facts: deepFreeze(facts),
    rules,
    canonicalText: canonical,
    contentHash: sha256Hex(encodeUtf8(canonical)),
  };
}

/**
 * Loads a configuration file. `filePath` gives the folder and the file name
 * (`<driveCode>/v<version>.json`). The bytes do not change. Never throws.
 */
export function loadDriveConfig(
  bytes: Uint8Array,
  filePath: string,
  options: LoadOptions = {},
): DriveConfigResult {
  try {
    const decoded = decodeJsonFile(bytes, DRIVE_LIMITS.configBytes);
    if (!decoded.ok) {
      return decoded;
    }
    // The file name check comes between the encoding and the JSON text.
    const fileName = fileNameOf(filePath);
    if (fileName === null) {
      return single('', 'invalid_file_name');
    }
    return loadText(decoded.text, fileName, options);
  } catch {
    return single('', 'invalid_value');
  }
}

/** Loads the canonical text of a recorded version. No file name check. Never throws. */
export function loadDriveConfigText(text: string, options: LoadOptions = {}): DriveConfigResult {
  try {
    if (encodeUtf8(text).length > DRIVE_LIMITS.configBytes) {
      return single('', 'file_too_large', { max: DRIVE_LIMITS.configBytes });
    }
    return loadText(text, null, options);
  } catch {
    return single('', 'invalid_value');
  }
}
