import type { DraftValue } from './types.js';

/** An object with the prototype Object.prototype or null (not an array, not a class instance). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * The value of an own data property. `undefined` for no own property and for a property with a
 * getter: the getter is not called.
 */
export function ownValue(source: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
}

/** True for a property with a getter or a setter. */
export function isAccessor(source: object, key: string): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  return descriptor !== undefined && !('value' in descriptor);
}

export function isDraftValue(value: unknown): value is DraftValue {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}
