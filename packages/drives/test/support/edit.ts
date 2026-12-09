import { drivePath, driveText } from './files.js';

/** A JSON object of a test copy. */
export interface JsonObject {
  [key: string]: unknown;
}

export interface FileCopy {
  bytes: Uint8Array;
  path: string;
}

/** A "secret" text for a test, made at run time (gitleaks reads each commit). */
export const SECRET_TEXT = ['S3cret', 'Value', 'For', 'Test'].join('-');

/** The keys and indexes of a path such as `rules.fee.rows[1].channels`. */
function segments(path: string): (string | number)[] {
  const found: (string | number)[] = [];
  for (const part of path.split('.')) {
    const match = /^([^[]*)((?:\[\d+\])*)$/.exec(part);
    if (match === null) {
      throw new Error(`bad path ${path}`);
    }
    if (match[1] !== '') {
      found.push(match[1] ?? '');
    }
    for (const index of (match[2] ?? '').matchAll(/\[(\d+)\]/g)) {
      found.push(Number(index[1]));
    }
  }
  return found;
}

function child(node: unknown, key: string | number, path: string): unknown {
  if (typeof node !== 'object' || node === null) {
    throw new Error(`no node at ${path}`);
  }
  return (node as Record<string | number, unknown>)[key];
}

/** The parent node and the last key of a path. */
function parentOf(
  root: JsonObject,
  path: string,
): [Record<string | number, unknown>, string | number] {
  const keys = segments(path);
  const last = keys.pop();
  if (last === undefined) {
    throw new Error('empty path');
  }
  let node: unknown = root;
  for (const key of keys) {
    node = child(node, key, path);
  }
  if (typeof node !== 'object' || node === null) {
    throw new Error(`no node at ${path}`);
  }
  return [node as Record<string | number, unknown>, last];
}

/** The value at a path. */
export function getAt(root: JsonObject, path: string): unknown {
  let node: unknown = root;
  for (const key of segments(path)) {
    node = child(node, key, path);
  }
  return node;
}

/** Sets the value at a path (as an own key, also for `__proto__`). */
export function setAt(root: JsonObject, path: string, value: unknown): void {
  const [parent, key] = parentOf(root, path);
  Object.defineProperty(parent, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** Removes the key at a path. */
export function removeAt(root: JsonObject, path: string): void {
  const [parent, key] = parentOf(root, path);
  if (Array.isArray(parent) && typeof key === 'number') {
    parent.splice(key, 1);
  } else {
    // A copy of a test: the key goes away.
    Reflect.deleteProperty(parent, key);
  }
}

/** The committed configuration of a drive as an object (a new copy for each call). */
export function committed(code: string, name = 'v1.json'): JsonObject {
  return JSON.parse(driveText(code, name)) as JsonObject;
}

/** The bytes and the path of a copy of the committed configuration, with a change. */
export function edited(
  code: string,
  change: (config: JsonObject) => void,
  path: string = drivePath(code),
): FileCopy {
  const config = committed(code);
  change(config);
  return withRaw(`${JSON.stringify(config, null, 2)}\n`, path);
}

/** The bytes and the path of a text (also a text that is not JSON). */
export function withRaw(text: string, path: string): FileCopy {
  return { bytes: new TextEncoder().encode(text), path };
}
