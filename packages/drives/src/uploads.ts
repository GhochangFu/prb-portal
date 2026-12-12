import { UPLOAD_LIMITS } from '@prb/rules';
import type { DocumentConfig } from '@prb/rules';
import { childPath } from './errors.js';
import type { ErrorList } from './errors.js';
import { checkKeys, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import type { Json } from './json.js';
import type { DocumentUploadRule, ImageUploadRule, UploadFacts } from './types.js';

const BYTES_PER_KB = 1024;
const IMAGE_KEYS = ['contentTypes', 'minKb', 'maxKb', 'widthPx', 'heightPx'];
const DOCUMENT_KEYS = ['contentTypes', 'minKb', 'maxKb'];
const PART_NAMES = ['photo', 'signature', 'documents'];

/** The limits of a file in a drive file with no `uploads` key (the form of the old portal). */
export const LEGACY_UPLOADS: UploadFacts = Object.freeze({
  photo: Object.freeze({
    contentTypes: Object.freeze(['image/jpeg']) as string[],
    minBytes: 10 * BYTES_PER_KB,
    maxBytes: 50 * BYTES_PER_KB,
    widthPx: 138,
    heightPx: 177,
  }),
  signature: Object.freeze({
    contentTypes: Object.freeze(['image/jpeg']) as string[],
    minBytes: 10 * BYTES_PER_KB,
    maxBytes: 30 * BYTES_PER_KB,
    widthPx: 350,
    heightPx: 90,
  }),
  documents: Object.freeze({
    contentTypes: Object.freeze(['application/pdf']) as string[],
    minBytes: 100 * BYTES_PER_KB,
    maxBytes: 300 * BYTES_PER_KB,
  }),
});

/** An integer in a range. `null` with an error when the key is missing or not valid. */
function checkInteger(
  part: JsonObject,
  key: string,
  range: { min: number; max: number },
  path: string,
  errors: ErrorList,
): number | null {
  const value = required(part, key, path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, key);
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  if (value < range.min) {
    errors.add(at, 'below_min', { min: range.min });
    return null;
  }
  if (value > range.max) {
    errors.add(at, 'above_max', { max: range.max });
    return null;
  }
  return value;
}

/** 1 or more content types of the allowed list, no repeat. `null` with an error otherwise. */
function checkContentTypes(
  part: JsonObject,
  allowed: readonly string[],
  path: string,
  errors: ErrorList,
): string[] | null {
  const value = required(part, 'contentTypes', path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'contentTypes');
  if (!Array.isArray(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  if (value.length === 0) {
    errors.add(at, 'below_min', { min: 1 });
    return null;
  }
  const before = errors.size;
  value.forEach((entry: Json, index) => {
    const entryAt = `${at}[${String(index)}]`;
    if (typeof entry !== 'string') {
      errors.add(entryAt, 'invalid_value');
    } else if (!allowed.includes(entry)) {
      errors.add(entryAt, 'not_in_list', { allowed: [...allowed] });
    } else if (value.indexOf(entry) !== index) {
      errors.add(entryAt, 'duplicate');
    }
  });
  return errors.size === before ? (value as string[]) : null;
}

interface SizeLimits {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
}

/** The content types and the size range of a part. */
function checkSizeLimits(
  part: JsonObject,
  allowed: readonly string[],
  path: string,
  errors: ErrorList,
): SizeLimits | null {
  const kb = { min: UPLOAD_LIMITS.minKb, max: UPLOAD_LIMITS.maxKb };
  const contentTypes = checkContentTypes(part, allowed, path, errors);
  const minKb = checkInteger(part, 'minKb', kb, path, errors);
  const maxKb = checkInteger(part, 'maxKb', kb, path, errors);
  if (minKb !== null && maxKb !== null && minKb > maxKb) {
    errors.add(path, 'min_above_max');
    return null;
  }
  if (contentTypes === null || minKb === null || maxKb === null) {
    return null;
  }
  return {
    contentTypes: [...contentTypes],
    minBytes: minKb * BYTES_PER_KB,
    maxBytes: maxKb * BYTES_PER_KB,
  };
}

/** The object of a part, or `null` with an error. */
function partOf(
  uploads: JsonObject,
  name: string,
  keys: readonly string[],
  errors: ErrorList,
): JsonObject | null {
  const value = required(uploads, name, 'uploads', errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath('uploads', name);
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  checkKeys(value, keys, at, errors);
  return value;
}

function checkImage(uploads: JsonObject, name: string, errors: ErrorList): ImageUploadRule | null {
  const part = partOf(uploads, name, IMAGE_KEYS, errors);
  if (part === null) {
    return null;
  }
  const at = childPath('uploads', name);
  const size = checkSizeLimits(part, UPLOAD_LIMITS.imageTypes, at, errors);
  const pixels = { min: UPLOAD_LIMITS.minPx, max: UPLOAD_LIMITS.maxPx };
  const widthPx = checkInteger(part, 'widthPx', pixels, at, errors);
  const heightPx = checkInteger(part, 'heightPx', pixels, at, errors);
  if (size === null || widthPx === null || heightPx === null) {
    return null;
  }
  return { ...size, widthPx, heightPx };
}

function checkDocumentDefault(uploads: JsonObject, errors: ErrorList): DocumentUploadRule | null {
  const part = partOf(uploads, 'documents', DOCUMENT_KEYS, errors);
  if (part === null) {
    return null;
  }
  return checkSizeLimits(part, UPLOAD_LIMITS.documentTypes, 'uploads.documents', errors);
}

/**
 * Checks the key `uploads` of a drive file. A file with no key gets `LEGACY_UPLOADS`. The result is
 * `null` when the key has an error.
 */
export function checkUploads(root: JsonObject, errors: ErrorList): UploadFacts | null {
  const value = root.uploads;
  if (value === undefined) {
    return LEGACY_UPLOADS;
  }
  if (!isObject(value)) {
    errors.add('uploads', 'invalid_value');
    return null;
  }
  checkKeys(value, PART_NAMES, 'uploads', errors);
  const photo = checkImage(value, 'photo', errors);
  const signature = checkImage(value, 'signature', errors);
  const documents = checkDocumentDefault(value, errors);
  if (photo === null || signature === null || documents === null) {
    return null;
  }
  return { photo, signature, documents };
}

/** The file limits of a document: its own keys, else the document default of the file. */
export function documentUploadRule(
  uploads: UploadFacts,
  document: DocumentConfig,
): DocumentUploadRule {
  const fallback = uploads.documents;
  return {
    contentTypes: [...(document.contentTypes ?? fallback.contentTypes)],
    minBytes: document.minKb === undefined ? fallback.minBytes : document.minKb * BYTES_PER_KB,
    maxBytes: document.maxKb === undefined ? fallback.maxBytes : document.maxKb * BYTES_PER_KB,
  };
}
