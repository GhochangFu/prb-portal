import { LIMITS } from './limits.js';
import { ErrorList, indexPath, keyPath } from './errors.js';

/** A marker in the copy. Each marker is a frozen constant, compared with `===`. */
export interface Marker {
  readonly marker: 'invalid' | 'too_deep' | 'too_large';
}

/** The value is not JSON data. The error is in the list already. */
export const INVALID: Marker = Object.freeze({ marker: 'invalid' });
/** The value is nested deeper than the limit of the copy. */
export const TOO_DEEP: Marker = Object.freeze({ marker: 'too_deep' });
/** A list or an object that is too big to copy. */
export const TOO_LARGE: Marker = Object.freeze({ marker: 'too_large' });

/** A node of the copy: JSON data, with markers in the places of values that were not copied. */
export type Snap = null | boolean | number | string | Snap[] | SnapObject | Marker;
export interface SnapObject {
  [key: string]: Snap;
}

export function isMarker(node: Snap): node is Marker {
  return node === INVALID || node === TOO_DEEP || node === TOO_LARGE;
}

export function isSnapObject(node: Snap | undefined): node is SnapObject {
  return typeof node === 'object' && node !== null && !Array.isArray(node) && !isMarker(node);
}

/** The most entries of an array that the copy keeps. */
const MAX_ARRAY = LIMITS.conditionNodes + 1;
/** The most keys of an object that the copy keeps. */
const MAX_KEYS = 2_000;
/** The most values in one copy, primitives too. This stops an input where many parts share one child. */
const MAX_VALUES = 2_000_000;

interface Frame {
  source: object;
  target: Snap[] | SnapObject;
  path: string;
  depth: number;
}

interface Read {
  value: Snap;
  frame?: Frame;
}

function isPlainObject(source: object): boolean {
  const proto: unknown = Object.getPrototypeOf(source);
  return proto === Object.prototype || proto === null;
}

/** Reads 1 value. A container gets an empty target and a frame; the loop fills it later. */
function read(
  source: unknown,
  path: string,
  depth: number,
  errors: ErrorList,
  budget: { left: number },
  deep: string[],
): Read {
  budget.left -= 1;
  if (budget.left < 0) {
    return { value: TOO_LARGE };
  }
  if (source === null || typeof source === 'boolean' || typeof source === 'string') {
    return { value: source };
  }
  if (typeof source === 'number') {
    if (Number.isFinite(source)) {
      return { value: source };
    }
    errors.add(path, 'invalid_value');
    return { value: INVALID };
  }
  if (typeof source !== 'object') {
    errors.add(path, 'invalid_value');
    return { value: INVALID };
  }
  if (depth > LIMITS.copyDepth) {
    deep.push(path);
    return { value: TOO_DEEP };
  }
  if (Array.isArray(source)) {
    if (Object.getPrototypeOf(source) !== Array.prototype) {
      errors.add(path, 'invalid_value');
      return { value: INVALID };
    }
    if (source.length > MAX_ARRAY) {
      return { value: TOO_LARGE };
    }
    const target: Snap[] = [];
    return { value: target, frame: { source, target, path, depth } };
  }
  if (!isPlainObject(source)) {
    errors.add(path, 'invalid_value');
    return { value: INVALID };
  }
  const keys = Object.keys(source);
  if (keys.length > MAX_KEYS) {
    return { value: TOO_LARGE };
  }
  const target: SnapObject = Object.create(null) as SnapObject;
  return { value: target, frame: { source, target, path, depth } };
}

/**
 * True when the copy must stop: the budget is used up, or the copy has added more errors than
 * `LIMITS.maxCopyErrors`. Then the budget is set to the overrun state.
 */
function stopped(copyErrors: number, budget: { left: number }): boolean {
  if (copyErrors > LIMITS.maxCopyErrors) {
    budget.left = -1;
  }
  return budget.left < 0;
}

/** Defines an own data property. This is safe for the key `__proto__`. */
function define(target: SnapObject, key: string, value: Snap): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** The value of an own data property, or `INVALID` for a getter, a setter or a hole. */
function ownValue(source: object, key: string): { found: boolean; value: unknown } {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  if (descriptor === undefined || !('value' in descriptor)) {
    return { found: false, value: undefined };
  }
  return { found: true, value: descriptor.value as unknown };
}

/**
 * Makes a clean copy of the input in one loop with a stack. An object of the copy has a `null`
 * prototype. A value that is not JSON data gives `invalid_value` and the marker `INVALID`.
 */
export function snapshot(
  input: unknown,
  errors: ErrorList,
  rootPath: string,
  deep: string[],
): Snap {
  const budget = { left: MAX_VALUES };
  const base = errors.size;
  const first = read(input, rootPath, 0, errors, budget, deep);
  const stack: Frame[] = first.frame === undefined ? [] : [first.frame];
  for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
    if (budget.left < 0) {
      // The copy is too large. Stop here: the rest of the frames would only add markers.
      errors.clear();
      deep.length = 0;
      return TOO_LARGE;
    }
    const { source, target, path, depth } = frame;
    if (Array.isArray(target)) {
      for (let index = 0; index < (source as unknown[]).length; index += 1) {
        if (stopped(errors.size - base + deep.length, budget)) {
          break;
        }
        const childAt = indexPath(path, index);
        const own = ownValue(source, String(index));
        if (!own.found) {
          budget.left -= 1;
          errors.add(childAt, 'invalid_value');
          target.push(INVALID);
          continue;
        }
        const child = read(own.value, childAt, depth + 1, errors, budget, deep);
        target.push(child.value);
        if (child.frame !== undefined) {
          stack.push(child.frame);
        }
      }
    } else {
      for (const key of Object.keys(source)) {
        if (stopped(errors.size - base + deep.length, budget)) {
          break;
        }
        const childAt = keyPath(path, key);
        const own = ownValue(source, key);
        if (!own.found) {
          budget.left -= 1;
          errors.add(childAt, 'invalid_value');
          define(target, key, INVALID);
          continue;
        }
        const child = read(own.value, childAt, depth + 1, errors, budget, deep);
        define(target, key, child.value);
        if (child.frame !== undefined) {
          stack.push(child.frame);
        }
      }
    }
  }
  if (stopped(errors.size - base + deep.length, budget)) {
    errors.clear();
    deep.length = 0;
    return TOO_LARGE;
  }
  return first.value;
}
