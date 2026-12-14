import { compareDriveConfigs } from './compare.js';
import type { ConfigChange } from './compare.js';
import type { Json } from './json.js';
import type { DriveConfigResult } from './types.js';

export type ChangeSection = 'dates' | 'eligibility' | 'form' | 'fees' | 'other';

/** 1 change with the name of the item (for example `age band g_mf`) that the change belongs to. */
export interface ReadableChange extends ConfigChange {
  item: string;
}

export type ConfigChangeView =
  | { ok: true; identical: boolean; sections: Record<ChangeSection, ReadableChange[]> }
  | { ok: false; code: 'different_drive' | 'invalid_config' };

/** The paths that are not shown: each version changes them. */
const HIDDEN_PATHS: readonly string[] = ['version', 'rules.version'];

/** The paths of the section `dates`. A path under `editWindow` is a date too. */
const DATE_PATHS: readonly string[] = [
  'opensAt',
  'closesAt',
  'ageReferenceDate',
  'rules.age.referenceDate',
];

/**
 * The lists whose entries have a name for a reader: the path of the list, the word, and the key of
 * an entry that holds the name.
 */
const NAMED_LISTS: readonly (readonly [list: string, word: string, key: string])[] = [
  ['rules.age.bands', 'age band', 'id'],
  ['rules.eligibility.rules', 'rule', 'id'],
  ['rules.form.fields', 'field', 'id'],
  ['rules.fee.rows', 'fee row', 'id'],
  ['rules.documents', 'document', 'id'],
  ['posts', 'post', 'code'],
  ['seatMatrix.posts', 'seat post', 'post'],
  ['seatMatrix.horizontalKinds', 'horizontal kind', 'code'],
];

type JsonMap = { [key: string]: Json };

/** True when `path` is `prefix` or a path below `prefix`. */
function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`);
}

function sectionOf(path: string): ChangeSection {
  if (DATE_PATHS.includes(path) || isUnder(path, 'editWindow')) {
    return 'dates';
  }
  if (isUnder(path, 'rules.age') || isUnder(path, 'rules.eligibility')) {
    return 'eligibility';
  }
  if (isUnder(path, 'rules.form') || isUnder(path, 'rules.documents') || isUnder(path, 'uploads')) {
    return 'form';
  }
  if (isUnder(path, 'rules.fee') || isUnder(path, 'esahaj')) {
    return 'fees';
  }
  return 'other';
}

/** The list that holds the first index of a path: its path and the index. Or `null`. */
function firstIndexOf(path: string): { list: string; index: number } | null {
  const match = /^([^[]*)\[(\d+)\]/.exec(path);
  return match === null ? null : { list: match[1] ?? '', index: Number(match[2]) };
}

function isMap(value: Json | undefined): value is JsonMap {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value of a list at a dotted path of keys, as an own key only. */
function listAt(root: Json, list: string): Json[] | null {
  return listBelow(root, list.split('.'));
}

/** The list at the keys below a node, or `null`. Each step reads an own key only. */
function listBelow(node: Json | undefined, keys: readonly string[]): Json[] | null {
  const [key, ...rest] = keys;
  if (key === undefined) {
    return Array.isArray(node) ? node : null;
  }
  return isMap(node) && Object.hasOwn(node, key) ? listBelow(node[key], rest) : null;
}

/** The string value of the key `key` of the entry at an index of a list, or `null`. */
function idOf(root: Json, list: string, index: number, key: string): string | null {
  const entry = listAt(root, list)?.[index];
  if (isMap(entry) && Object.hasOwn(entry, key)) {
    const value = entry[key];
    return typeof value === 'string' ? value : null;
  }
  return null;
}

/**
 * The name of the item of a change. The id of a list entry comes from the version `b` for an added
 * or a changed entry, and from the version `a` for a removed entry.
 */
function itemOf(change: ConfigChange, a: Json, b: Json): string {
  const found = firstIndexOf(change.path);
  if (found === null) {
    return change.path.split(/[.[]/)[0] ?? change.path;
  }
  const named = NAMED_LISTS.find(([list]) => list === found.list);
  if (named !== undefined) {
    const id = idOf(change.change === 'removed' ? a : b, found.list, found.index, named[2]);
    if (id !== null) {
      return `${named[1]} ${id}`;
    }
  }
  return `${found.list} ${String(found.index)}`;
}

/**
 * The changes from version `a` to version `b` of 1 drive, in sections for a reader. Each change of
 * `compareDriveConfigs` is in 1 section, in the same order, except `version` and `rules.version`.
 * The inputs are not changed.
 */
export function describeConfigChanges(
  a: DriveConfigResult,
  b: DriveConfigResult,
): ConfigChangeView {
  if (!a.ok || !b.ok) {
    return { ok: false, code: 'invalid_config' };
  }
  const compared = compareDriveConfigs(a, b);
  if (!compared.ok) {
    return compared;
  }
  const sections: Record<ChangeSection, ReadableChange[]> = {
    dates: [],
    eligibility: [],
    form: [],
    fees: [],
    other: [],
  };
  const before = JSON.parse(a.canonicalText) as Json;
  const after = JSON.parse(b.canonicalText) as Json;
  for (const change of compared.changes) {
    if (!HIDDEN_PATHS.includes(change.path)) {
      sections[sectionOf(change.path)].push({ ...change, item: itemOf(change, before, after) });
    }
  }
  const identical = Object.values(sections).every((list) => list.length === 0);
  return { ok: true, identical, sections };
}
