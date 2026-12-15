// The body of the final submit (R1-16, planner decision P10). In the entry `./form`.
import { CHECKLIST_DIGEST_PATTERN } from './checklist-digest.js';
import { isAccessor, isPlainObject, ownValue } from './own.js';

/** The body of the final submit. */
export interface SubmitBody {
  version: number;
  /** The ticked boxes, each 1 time, in the order of the body. Absent: []. */
  checklist: string[];
  /** Absent: false. */
  declaration: boolean;
  /** Absent: undefined. */
  place: string | undefined;
  /** Absent: 'en'. */
  language: 'en' | 'bn';
  /** The digest of the checklist values that the preview showed (owner decision OQ6). Required. */
  checklistDigest: string;
}

/** The largest value of a PostgreSQL integer. */
const MAX_VERSION = 2_147_483_647;
const BODY_KEYS: readonly string[] = [
  'version',
  'checklist',
  'declaration',
  'place',
  'language',
  'checklistDigest',
];
const MAX_CHECKLIST = 64;
const CHECKLIST_ID = /^[a-z][a-z0-9_]{0,63}$/;
const LANGUAGES: readonly string[] = ['en', 'bn'];

/** The value, or the default for an absent key (null is a value). */
function withDefault(value: unknown, fallback: unknown): unknown {
  return value === undefined ? fallback : value;
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_VERSION;
}

/** The ticked boxes without a repeat, or null. */
function checklistOf(value: unknown): string[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_CHECKLIST) {
    return null;
  }
  const ids: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const entry: unknown = value[index];
    if (typeof entry !== 'string' || !CHECKLIST_ID.test(entry)) {
      return null;
    }
    if (!ids.includes(entry)) {
      ids.push(entry);
    }
  }
  return ids;
}

/**
 * null: not a plain object; a key that is not version, checklist, declaration, place, language,
 * checklistDigest; version absent or not an integer from 1 to 2147483647; checklistDigest absent
 * or not 64 lower-case hex digits; checklist not a list, with more than 64
 * entries, or with an entry that does not match /^[a-z][a-z0-9_]{0,63}$/; declaration not a
 * boolean; place not a text; language not 'en' or 'bn'. A key with a getter is refused.
 */
export function parseSubmitBody(body: unknown): SubmitBody | null {
  if (!isPlainObject(body)) {
    return null;
  }
  const keys = Reflect.ownKeys(body);
  if (
    !keys.every(
      (key) => typeof key === 'string' && BODY_KEYS.includes(key) && !isAccessor(body, key),
    )
  ) {
    return null;
  }
  const version = ownValue(body, 'version');
  const checklist = checklistOf(ownValue(body, 'checklist'));
  const declaration = withDefault(ownValue(body, 'declaration'), false);
  const place = ownValue(body, 'place');
  const language = withDefault(ownValue(body, 'language'), 'en');
  const checklistDigest = ownValue(body, 'checklistDigest');
  if (
    !isVersion(version) ||
    typeof checklistDigest !== 'string' ||
    !CHECKLIST_DIGEST_PATTERN.test(checklistDigest) ||
    checklist === null ||
    typeof declaration !== 'boolean' ||
    (place !== undefined && typeof place !== 'string') ||
    typeof language !== 'string' ||
    !LANGUAGES.includes(language)
  ) {
    return null;
  }
  return {
    version,
    checklist,
    declaration,
    place,
    language: language === 'bn' ? 'bn' : 'en',
    checklistDigest,
  };
}
