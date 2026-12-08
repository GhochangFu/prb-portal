import type { Condition } from './types.js';

/** A value that a condition can read: the value of a shown field without an error. */
export type UsableValue = string | number | boolean;

/** The result of a condition: true, false, or unknown (null). */
export type Tri = true | false | null;

type Used = ReadonlyMap<string, UsableValue>;

/** Compares 2 values of the same type. A different type or an unknown operator gives unknown. */
export function compare(op: string, left: UsableValue, right: UsableValue): Tri {
  if (typeof left !== typeof right) {
    return null;
  }
  switch (op) {
    case 'eq':
      return left === right;
    case 'ne':
      return left !== right;
    case 'gt':
      return left > right;
    case 'gte':
      return left >= right;
    case 'lt':
      return left < right;
    case 'lte':
      return left <= right;
    default:
      return null;
  }
}

/**
 * Evaluates a condition. A leaf is unknown when its field has no usable value. `is_set` is
 * never unknown. A condition that is absent is true. A parsed configuration has a depth of 16 or
 * less, thus the recursion is safe.
 */
export function evaluateCondition(condition: Condition | undefined, used: Used): Tri {
  if (condition === undefined) {
    return true;
  }
  switch (condition.op) {
    case 'all': {
      let unknown = false;
      for (const child of condition.of) {
        const result = evaluateCondition(child, used);
        if (result === false) {
          return false;
        }
        if (result === null) {
          unknown = true;
        }
      }
      return unknown ? null : true;
    }
    case 'any': {
      let unknown = false;
      for (const child of condition.of) {
        const result = evaluateCondition(child, used);
        if (result === true) {
          return true;
        }
        if (result === null) {
          unknown = true;
        }
      }
      return unknown ? null : false;
    }
    case 'not': {
      const result = evaluateCondition(condition.of, used);
      return result === null ? null : !result;
    }
    case 'is_set':
      return used.has(condition.field);
    default:
      break;
  }
  const value = used.get(condition.field);
  if (value === undefined) {
    return null;
  }
  switch (condition.op) {
    case 'in':
      return typeof value === 'string' && condition.values.includes(value);
    case 'not_in':
      return typeof value === 'string' && !condition.values.includes(value);
    case 'is_true':
      return value === true;
    case 'eq':
    case 'ne':
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      return compare(condition.op, value, condition.value);
    default:
      return null;
  }
}

/** The ids of the fields of the leaves of a condition, in the order of the text. May repeat. */
export function conditionFields(condition: Condition | undefined): string[] {
  const out: string[] = [];
  collect(condition, out);
  return out;
}

function collect(condition: Condition | undefined, out: string[]): void {
  if (condition === undefined) {
    return;
  }
  switch (condition.op) {
    case 'all':
    case 'any':
      for (const child of condition.of) {
        collect(child, out);
      }
      return;
    case 'not':
      collect(condition.of, out);
      return;
    default:
      out.push(condition.field);
  }
}

/** The fields of the leaves that have no usable value, in text order, each 1 time. */
export function missingFields(condition: Condition, used: Used): string[] {
  const out: string[] = [];
  for (const field of conditionFields(condition)) {
    if (!used.has(field) && !out.includes(field)) {
      out.push(field);
    }
  }
  return out;
}
