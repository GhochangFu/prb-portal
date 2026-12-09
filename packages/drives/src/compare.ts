import type { Json } from './json.js';
import type { DriveConfigResult } from './types.js';

/** 1 change between 2 versions. `old` and `new` are the values of the files (as written). */
export interface ConfigChange {
  path: string;
  change: 'added' | 'removed' | 'changed';
  old?: Json;
  new?: Json;
}

export type CompareResult =
  { ok: true; changes: ConfigChange[] } | { ok: false; code: 'different_drive' | 'invalid_config' };

/** A key or a list index of a path. */
type Segment = string | number;

interface Found {
  segments: Segment[];
  change: ConfigChange;
}

type JsonMap = { [key: string]: Json };

function isMap(value: Json): value is JsonMap {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pathOf(segments: readonly Segment[]): string {
  let path = '';
  for (const segment of segments) {
    if (typeof segment === 'number') {
      path = `${path}[${String(segment)}]`;
    } else {
      path = path === '' ? segment : `${path}.${segment}`;
    }
  }
  return path;
}

/**
 * The value of a canonical text, as plain objects. Each call gives a new copy. A key is read only
 * as an own key (`Object.hasOwn`), so a key such as `constructor` is not taken from a prototype.
 */
function valueOf(text: string): Json {
  return JSON.parse(text) as Json;
}

/** Walks 2 values and adds 1 entry for each path that differs. An explicit stack is used. */
function walk(left: Json, right: Json, found: Found[]): void {
  const stack: [Json, Json, Segment[]][] = [[left, right, []]];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const [a, b, segments] = item;
    if (isMap(a) && isMap(b)) {
      for (const key of Object.keys(a)) {
        const next = [...segments, key];
        const own = a[key] as Json;
        if (Object.hasOwn(b, key)) {
          stack.push([own, b[key] as Json, next]);
        } else {
          found.push({
            segments: next,
            change: { path: pathOf(next), change: 'removed', old: own },
          });
        }
      }
      for (const key of Object.keys(b)) {
        if (!Object.hasOwn(a, key)) {
          const next = [...segments, key];
          found.push({
            segments: next,
            change: { path: pathOf(next), change: 'added', new: b[key] as Json },
          });
        }
      }
    } else if (Array.isArray(a) && Array.isArray(b)) {
      const length = Math.max(a.length, b.length);
      for (let index = 0; index < length; index += 1) {
        const next = [...segments, index];
        if (index >= b.length) {
          found.push({
            segments: next,
            change: { path: pathOf(next), change: 'removed', old: a[index] as Json },
          });
        } else if (index >= a.length) {
          found.push({
            segments: next,
            change: { path: pathOf(next), change: 'added', new: b[index] as Json },
          });
        } else {
          stack.push([a[index] as Json, b[index] as Json, next]);
        }
      }
    } else if (a !== b) {
      // A leaf that differs, or 2 values of different JSON types.
      found.push({
        segments,
        change: { path: pathOf(segments), change: 'changed', old: a, new: b },
      });
    }
  }
}

/**
 * Path order: part by part; 2 keys with `<`, 2 indexes as numbers. 2 paths of 1 compare never
 * have a key and an index at the same place, and no path is the start of another path.
 */
function compareSegments(a: readonly Segment[], b: readonly Segment[]): number {
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const x = a[index] as Segment;
    const y = b[index] as Segment;
    if (x !== y) {
      if (typeof x === 'number' && typeof y === 'number') {
        return x - y;
      }
      return String(x) < String(y) ? -1 : 1;
    }
  }
  return a.length - b.length;
}

/**
 * The changes from version `a` to version `b` of 1 drive. The function reads the canonical text of
 * each side, so key order and white space are not changes. The inputs are not changed.
 */
export function compareDriveConfigs(a: DriveConfigResult, b: DriveConfigResult): CompareResult {
  if (!a.ok || !b.ok) {
    return { ok: false, code: 'invalid_config' };
  }
  if (a.facts.driveCode !== b.facts.driveCode) {
    return { ok: false, code: 'different_drive' };
  }
  const found: Found[] = [];
  walk(valueOf(a.canonicalText), valueOf(b.canonicalText), found);
  found.sort((x, y) => compareSegments(x.segments, y.segments));
  return { ok: true, changes: found.map((entry) => entry.change) };
}
