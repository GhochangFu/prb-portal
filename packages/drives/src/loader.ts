import { parseRuleConfig } from '@prb/rules';
import type { RuleConfig } from '@prb/rules';
import { canonicalText } from './canonical.js';
import { ErrorList, childPath, failure, keyPath, single } from './errors.js';
import { checkFacts, isObject } from './facts.js';
import type { CheckedFacts, FileName, JsonObject } from './facts.js';
import { parseJson } from './json.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import { sha256Hex } from './sha256.js';
import { decodeUtf8, encodeUtf8 } from './utf8.js';
import type { DriveConfigResult, DriveFacts } from './types.js';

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

/** Checks the rules with `@prb/rules` and with the rules of a drive. */
function checkRules(root: JsonObject, checked: CheckedFacts, errors: ErrorList): RuleConfig | null {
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
  return parsed.ok ? parsed.config : null;
}

/** Loads a JSON text after the checks of size, encoding and file name. */
function loadText(text: string, fileName: FileName | null): DriveConfigResult {
  const parsed = parseJson(text);
  if (!parsed.ok) {
    return parsed.code === 'too_deep'
      ? single('', 'too_deep', { max: DRIVE_LIMITS.jsonDepth })
      : single('', 'invalid_json', { line: parsed.line, column: parsed.column });
  }
  const errors = new ErrorList();
  if (parsed.duplicates.length > 0) {
    // The loader does not choose 1 of the values: no other check runs.
    for (const path of parsed.duplicates) {
      errors.add(path, 'duplicate_key');
    }
    return failure(errors);
  }
  if (!isObject(parsed.value)) {
    return single('', 'invalid_value');
  }
  // The rules and the facts come from the canonical text, so that the key order of each object is
  // the same for a file and for a recorded version.
  const canonical = canonicalText(parsed.value);
  const again = parseJson(canonical);
  const root = again.ok && isObject(again.value) ? again.value : parsed.value;
  const checked = checkFacts(root, fileName, errors);
  const rules = checkRules(root, checked, errors);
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
export function loadDriveConfig(bytes: Uint8Array, filePath: string): DriveConfigResult {
  try {
    if (bytes.length > DRIVE_LIMITS.configBytes) {
      return single('', 'file_too_large', { max: DRIVE_LIMITS.configBytes });
    }
    const text = decodeUtf8(bytes);
    if (text === null) {
      return single('', 'invalid_encoding');
    }
    const fileName = fileNameOf(filePath);
    if (fileName === null) {
      return single('', 'invalid_file_name');
    }
    return loadText(text, fileName);
  } catch {
    return single('', 'invalid_value');
  }
}

/** Loads the canonical text of a recorded version. No file name check. Never throws. */
export function loadDriveConfigText(text: string): DriveConfigResult {
  try {
    if (encodeUtf8(text).length > DRIVE_LIMITS.configBytes) {
      return single('', 'file_too_large', { max: DRIVE_LIMITS.configBytes });
    }
    return loadText(text, null);
  } catch {
    return single('', 'invalid_value');
  }
}
