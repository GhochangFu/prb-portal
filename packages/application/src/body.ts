import { isPlainObject, ownValue } from './own.js';

/** The body of a save of a section. */
export interface SaveBody {
  version: number;
  values: Record<string, unknown>;
}

/** The largest value of a PostgreSQL integer. */
const MAX_VERSION = 2_147_483_647;
const BODY_KEYS: readonly string[] = ['version', 'values'];

/**
 * null: not an object, a key that is not `version` or `values`, `version` not an integer from 1
 * to 2147483647, `values` not a plain object.
 */
export function parseSaveBody(body: unknown): SaveBody | null {
  if (!isPlainObject(body)) {
    return null;
  }
  const keys = Object.keys(body);
  if (keys.length !== BODY_KEYS.length || !keys.every((key) => BODY_KEYS.includes(key))) {
    return null;
  }
  const version = ownValue(body, 'version');
  const values = ownValue(body, 'values');
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1 ||
    version > MAX_VERSION
  ) {
    return null;
  }
  return isPlainObject(values) ? { version, values } : null;
}
