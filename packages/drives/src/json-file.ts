import type { RuleError } from '@prb/rules';
import { ErrorList, failure, single } from './errors.js';
import { codePoints, isObject } from './facts.js';
import type { JsonObject } from './facts.js';
import { parseJson } from './json.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import { decodeUtf8 } from './utf8.js';

export type JsonFileResult =
  { ok: true; root: JsonObject; text: string } | { ok: false; errors: RuleError[] };

/**
 * Reads a JSON file whose root is an object, with the rules of a configuration file: the size,
 * UTF-8 without a byte order mark and without a byte 00, strict JSON, no repeated key. Each of
 * these checks stops the read with its errors. The objects of `root` have no prototype.
 */
export function readJsonObject(bytes: Uint8Array, maxBytes: number): JsonFileResult {
  if (bytes.length > maxBytes) {
    return single('', 'file_too_large', { max: maxBytes });
  }
  const text = decodeUtf8(bytes);
  if (text === null) {
    return single('', 'invalid_encoding');
  }
  const parsed = parseJson(text);
  if (!parsed.ok) {
    return parsed.code === 'too_deep'
      ? single('', 'too_deep', { max: DRIVE_LIMITS.jsonDepth })
      : single('', 'invalid_json', { line: parsed.line, column: parsed.column });
  }
  if (parsed.duplicates.length > 0) {
    const errors = new ErrorList();
    for (const path of parsed.duplicates) {
      errors.add(path, 'duplicate_key');
    }
    return failure(errors);
  }
  if (!isObject(parsed.value)) {
    return single('', 'invalid_value');
  }
  return { ok: true, root: parsed.value, text };
}

/**
 * Checks a text value: `invalid_value` when it is not a text or has fewer than `min` code points,
 * `too_long` `{ max }` when it has more than `max` code points.
 */
export function checkText(
  value: Json,
  path: string,
  errors: ErrorList,
  max: number,
  min = 1,
): value is string {
  if (typeof value !== 'string' || codePoints(value) < min) {
    errors.add(path, 'invalid_value');
    return false;
  }
  if (value.length > 2 * max || codePoints(value) > max) {
    errors.add(path, 'too_long', { max });
    return false;
  }
  return true;
}
