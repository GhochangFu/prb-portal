import { childPath, echo } from './errors.js';
import type { ErrorList } from './errors.js';
import { checkKeys, codePoints, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import type { DeclarationFacts, DeclarationItemFacts } from './types.js';

/** The pseudo IDs of a checklist entry that are not form fields. */
export const PREVIEW_PSEUDO_IDS = ['name', 'post'] as const;
/** The checklist entries that show a value of the profile (lead decision L2). */
export const PREVIEW_PROFILE = {
  fatherName: 'father_name',
  motherName: 'mother_name',
  district: 'perm_district',
  policeStation: 'perm_police_station',
  postOffice: 'perm_post_office',
  pinCode: 'perm_pin_code',
  community: 'community',
} as const;
export type PreviewProfileKey = keyof typeof PREVIEW_PROFILE;
/** The IDs of `PREVIEW_PROFILE`. A form field with the same ID is the field (as `name`, `post`). */
export const PREVIEW_PROFILE_IDS: readonly string[] = Object.values(PREVIEW_PROFILE);
/** The 2 upload checks. They are always in the checklist, never in the list of the file. */
export const PREVIEW_UPLOAD_IDS = ['photo', 'signature'] as const;
/** The pattern of the ID of a declaration item. */
export const DECLARATION_ITEM_ID = /^[a-z][a-z0-9_]{0,31}$/;

const DECLARATION_KEYS = ['items'];
const ITEM_KEYS = ['id', 'en', 'bn'];

/** The IDs of the form fields of the rules, or `null` when `rules.form.fields` is not a list. */
function fieldIdsOf(root: JsonObject): Set<string> | null {
  const rules = root.rules;
  const form = isObject(rules) ? rules.form : undefined;
  const fields = isObject(form) ? form.fields : undefined;
  if (!Array.isArray(fields)) {
    return null;
  }
  const ids = new Set<string>();
  for (const field of fields) {
    if (isObject(field) && typeof field.id === 'string') {
      ids.add(field.id);
    }
  }
  return ids;
}

function isIn(list: readonly string[], value: string): boolean {
  return list.includes(value);
}

/** The key `previewChecklist`: `null` when it is absent, `undefined` when it has an error. */
function checkChecklist(root: JsonObject, errors: ErrorList): string[] | null | undefined {
  const value = root.previewChecklist;
  if (value === undefined) {
    return null;
  }
  const path = 'previewChecklist';
  if (!Array.isArray(value) || value.length < 1 || value.length > DRIVE_LIMITS.previewChecklist) {
    errors.add(path, 'invalid_value');
    return undefined;
  }
  const fieldIds = fieldIdsOf(root);
  const seen = new Set<string>();
  const ids: string[] = [];
  value.forEach((entry, index) => {
    const at = `${path}[${String(index)}]`;
    if (typeof entry !== 'string') {
      errors.add(at, 'invalid_value');
      return;
    }
    if (isIn(PREVIEW_UPLOAD_IDS, entry)) {
      errors.add(at, 'reserved_id', { id: entry });
    } else if (
      !isIn(PREVIEW_PSEUDO_IDS, entry) &&
      !isIn(PREVIEW_PROFILE_IDS, entry) &&
      fieldIds !== null &&
      !fieldIds.has(entry)
    ) {
      const field = echo(entry);
      errors.add(at, 'unknown_field', field === undefined ? {} : { field });
    } else if (seen.has(entry)) {
      const id = echo(entry);
      errors.add(at, 'duplicate_id', id === undefined ? {} : { id });
    } else {
      ids.push(entry);
    }
    seen.add(entry);
  });
  return ids.length === value.length ? ids : undefined;
}

/** The text `en` or `bn` of a declaration item, or `null` with an error. */
function checkText(item: JsonObject, key: string, path: string, errors: ErrorList): string | null {
  const value = required(item, key, path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, key);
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
  const max = DRIVE_LIMITS.declarationTextLength;
  if (value.length > 2 * max || codePoints(value) > max) {
    errors.add(at, 'too_long', { max });
    return null;
  }
  return value;
}

/** The ID of a declaration item, or `null` with an error. */
function checkItemId(
  item: JsonObject,
  path: string,
  seen: Set<string>,
  errors: ErrorList,
): string | null {
  const value = required(item, 'id', path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'id');
  if (typeof value !== 'string' || !DECLARATION_ITEM_ID.test(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  if (seen.has(value)) {
    errors.add(at, 'duplicate_id', { id: value });
    return null;
  }
  seen.add(value);
  return value;
}

/** 1 item of `declaration.items`, or `null` with an error. */
function checkItem(
  entry: Json,
  path: string,
  seen: Set<string>,
  errors: ErrorList,
): DeclarationItemFacts | null {
  if (!isObject(entry)) {
    errors.add(path, 'invalid_value');
    return null;
  }
  checkKeys(entry, ITEM_KEYS, path, errors);
  const id = checkItemId(entry, path, seen, errors);
  const en = checkText(entry, 'en', path, errors);
  const bn = checkText(entry, 'bn', path, errors);
  return id === null || en === null || bn === null ? null : { id, en, bn };
}

/** The key `declaration`: `null` when it is absent, `undefined` when it has an error. */
function checkDeclaration(
  root: JsonObject,
  errors: ErrorList,
): DeclarationFacts | null | undefined {
  const value = root.declaration;
  if (value === undefined) {
    return null;
  }
  const path = 'declaration';
  if (!isObject(value)) {
    errors.add(path, 'invalid_value');
    return undefined;
  }
  checkKeys(value, DECLARATION_KEYS, path, errors);
  const list = required(value, 'items', path, errors);
  if (list === undefined) {
    return undefined;
  }
  const at = childPath(path, 'items');
  if (!Array.isArray(list) || list.length < 1 || list.length > DRIVE_LIMITS.declarationItems) {
    errors.add(at, 'invalid_value');
    return undefined;
  }
  const seen = new Set<string>();
  const items: DeclarationItemFacts[] = [];
  list.forEach((entry, index) => {
    const item = checkItem(entry, `${at}[${String(index)}]`, seen, errors);
    if (item !== null) {
      items.push(item);
    }
  });
  return items.length === list.length ? { items } : undefined;
}

/** Checks the root keys `previewChecklist` and `declaration`. A key that is absent gives null. */
export function checkPreview(
  root: JsonObject,
  errors: ErrorList,
): { previewChecklist: string[] | null; declaration: DeclarationFacts | null } {
  const previewChecklist = checkChecklist(root, errors);
  const declaration = checkDeclaration(root, errors);
  return {
    previewChecklist: previewChecklist ?? null,
    declaration: declaration ?? null,
  };
}
