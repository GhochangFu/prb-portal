import { compare, conditionFields, evaluateCondition } from './conditions.js';
import type { UsableValue } from './conditions.js';
import { ErrorList, keyPath } from './errors.js';
import { hasIsoDateForm, parseIsoDate } from './dates.js';
import { countCodePoints, hasControlCharacter, isFormatName, matchesFormat } from './formats.js';
import { LIMITS } from './limits.js';
import type { FieldConfig, OptionConfig, RuleConfig } from './types.js';

/** The state of the form after the checks of the values. */
export interface FormState {
  used: Map<string, UsableValue>;
  visibleFields: string[];
  requiredFields: string[];
  errors: ErrorList;
}

/** The candidate values that the engine reads: own text keys, without getters. */
interface RawValues {
  map: Map<string, unknown>;
  /** False when `values` has no usable root. Then each field has no value. */
  ok: boolean;
}

/** Stands for the value of a property with a getter. It has no type of a field. */
const GETTER: object = Object.freeze({});

function isPlainObject(value: unknown): value is object {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Reads the values. Errors of the root, of getters and of unknown keys go to `errors`. */
function readValues(
  values: unknown,
  known: ReadonlyMap<string, number>,
  errors: ErrorList,
): RawValues {
  const map = new Map<string, unknown>();
  if (!isPlainObject(values)) {
    errors.add('values', 'wrong_type');
    return { map, ok: false };
  }
  const keys = Object.keys(values);
  if (keys.length > LIMITS.candidateKeys) {
    errors.add('values', 'too_large');
    return { map, ok: false };
  }
  let longKey = false;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(values, key);
    const path = keyPath('values', key);
    if (!known.has(key)) {
      if (path === 'values') {
        longKey = true;
      } else {
        errors.add(path, 'unknown_field');
      }
      continue;
    }
    if (descriptor === undefined || !('value' in descriptor)) {
      map.set(key, GETTER);
      continue;
    }
    map.set(key, descriptor.value);
  }
  if (longKey) {
    errors.add('values', 'unknown_field');
  }
  return { map, ok: true };
}

/**
 * The order of the fields: a field comes after the fields that its condition names. Else the
 * order is the configuration order. The references have no loop. An explicit stack is used.
 */
function fieldOrder(fields: readonly FieldConfig[], index: ReadonlyMap<string, number>): number[] {
  const order: number[] = [];
  const done: boolean[] = fields.map(() => false);
  const queued: boolean[] = fields.map(() => false);
  for (let start = 0; start < fields.length; start += 1) {
    if (done[start] === true) {
      continue;
    }
    const stack: { at: number; deps: number[]; next: number }[] = [];
    const open = (at: number): void => {
      const deps: number[] = [];
      for (const id of conditionFields(fields[at]?.showIf)) {
        const dep = index.get(id);
        if (dep !== undefined && done[dep] !== true && queued[dep] !== true) {
          deps.push(dep);
        }
      }
      queued[at] = true;
      stack.push({ at, deps, next: 0 });
    };
    open(start);
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (top === undefined) {
        break;
      }
      const dep = top.deps[top.next];
      if (dep !== undefined) {
        top.next += 1;
        if (done[dep] !== true && queued[dep] !== true) {
          open(dep);
        }
        continue;
      }
      done[top.at] = true;
      order.push(top.at);
      stack.pop();
    }
  }
  return order;
}

function decimalCount(value: number): number {
  const text = String(value);
  if (text.includes('e-')) {
    return Number.POSITIVE_INFINITY;
  }
  if (text.includes('e+')) {
    return 0;
  }
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** The first error of a value of a field, or null. The value is not missing. */
function checkValue(
  field: FieldConfig,
  value: unknown,
  errors: ErrorList,
  path: string,
  day: string | undefined,
): UsableValue | null {
  switch (field.type) {
    case 'yes_no':
      if (typeof value !== 'boolean') {
        errors.add(path, 'wrong_type');
        return null;
      }
      return value;
    case 'date':
      if (typeof value !== 'string' || !hasIsoDateForm(value)) {
        errors.add(path, 'wrong_type');
        return null;
      }
      if (parseIsoDate(value) === null) {
        errors.add(path, 'invalid_date');
        return null;
      }
      // R1-153: 2 texts of the form YYYY-MM-DD have the order of their days.
      if (field.notFuture === true && day !== undefined && value > day) {
        errors.add(path, 'future_date', { day });
        return null;
      }
      return value;
    case 'pick_list':
      if (typeof value !== 'string') {
        errors.add(path, 'wrong_type');
        return null;
      }
      if (!field.options.some((option) => option.code === value)) {
        errors.add(path, 'not_in_list');
        return null;
      }
      return value;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.add(path, 'wrong_type');
        return null;
      }
      if (value < field.min) {
        errors.add(path, 'below_min', { min: field.min });
        return null;
      }
      if (value > field.max) {
        errors.add(path, 'above_max', { max: field.max });
        return null;
      }
      if (decimalCount(value) > field.decimals) {
        errors.add(path, 'too_many_decimals', { decimals: field.decimals });
        return null;
      }
      return value;
    case 'text':
      return checkText(field, value, errors, path);
  }
}

function checkText(
  field: FieldConfig & { type: 'text' },
  value: unknown,
  errors: ErrorList,
  path: string,
): UsableValue | null {
  if (typeof value !== 'string') {
    errors.add(path, 'wrong_type');
    return null;
  }
  if (value.length > 8 * field.maxLength) {
    errors.add(path, 'too_long', { max: field.maxLength });
    return null;
  }
  const nfc = value.normalize('NFC');
  if (countCodePoints(nfc) > field.maxLength) {
    errors.add(path, 'too_long', { max: field.maxLength });
    return null;
  }
  if (hasControlCharacter(nfc)) {
    errors.add(path, 'format');
    return null;
  }
  if (field.format !== undefined && isFormatName(field.format)) {
    if (!matchesFormat(field.format, value) || !matchesFormat(field.format, nfc)) {
      errors.add(path, 'format');
      return null;
    }
  }
  return value;
}

/**
 * R1-93: true when the value of the `limitBy` field allows the option. An option with no
 * `allowedFor` is open to each value. With no value (or a value that is not text) the engine
 * cannot decide, so the option is allowed: the `limitBy` field gets its own error.
 */
export function isOptionAllowed(option: OptionConfig, limitValue: unknown): boolean {
  if (option.allowedFor === undefined || typeof limitValue !== 'string') {
    return true;
  }
  return option.allowedFor.includes(limitValue);
}

/** R1-93: false when the value is an option that the value of the `limitBy` field does not allow. */
function isAllowedValue(field: FieldConfig, value: UsableValue, raw: RawValues): boolean {
  if (field.type !== 'pick_list' || field.limitBy === undefined) {
    return true;
  }
  const option = field.options.find((item) => item.code === value);
  return option === undefined || isOptionAllowed(option, raw.map.get(field.limitBy));
}

function isMissing(field: FieldConfig, value: unknown): boolean {
  if (value === undefined || value === null) {
    return true;
  }
  return field.type === 'text' && typeof value === 'string' && value.trim() === '';
}

function checkCrossFieldRules(
  config: RuleConfig,
  used: Map<string, UsableValue>,
  errors: ErrorList,
) {
  for (const rule of config.form.crossFieldRules) {
    const left = used.get(rule.left);
    const right = used.get(rule.right);
    if (left === undefined || right === undefined || typeof left !== typeof right) {
      continue;
    }
    const shifted = typeof right === 'number' ? right + (rule.offset ?? 0) : right;
    if (compare(rule.op, left, shifted) === false) {
      errors.add(`values.${rule.left}`, 'cross_field', { ruleId: rule.id });
    }
  }
}

/**
 * Checks the values against the form of a parsed configuration. Never throws on bad values. `day`:
 * the latest date of a field with `notFuture` (a real `YYYY-MM-DD`); undefined: no check.
 */
export function evaluateForm(config: RuleConfig, values: unknown, day?: string): FormState {
  const errors = new ErrorList();
  const fields = config.form.fields;
  const index = new Map<string, number>();
  fields.forEach((field, at) => index.set(field.id, at));
  const raw = readValues(values, index, errors);
  const shown: boolean[] = fields.map(() => false);
  const usedInOrder = new Map<string, UsableValue>();
  for (const at of fieldOrder(fields, index)) {
    const field = fields[at];
    if (field === undefined || evaluateCondition(field.showIf, usedInOrder) !== true) {
      continue;
    }
    shown[at] = true;
    const value = raw.map.get(field.id);
    if (isMissing(field, value)) {
      if (field.required && raw.ok) {
        errors.add(`values.${field.id}`, 'required');
      }
      continue;
    }
    const usable = checkValue(field, value, errors, `values.${field.id}`, day);
    if (usable !== null && !isAllowedValue(field, usable, raw)) {
      errors.add(`values.${field.id}`, 'option_not_allowed');
      continue;
    }
    if (usable !== null) {
      usedInOrder.set(field.id, usable);
    }
  }
  const used = new Map<string, UsableValue>();
  const visibleFields: string[] = [];
  const requiredFields: string[] = [];
  fields.forEach((field, at) => {
    if (shown[at] !== true) {
      return;
    }
    visibleFields.push(field.id);
    if (field.required) {
      requiredFields.push(field.id);
    }
    const value = usedInOrder.get(field.id);
    if (value !== undefined) {
      used.set(field.id, value);
    }
  });
  checkCrossFieldRules(config, used, errors);
  return { used, visibleFields, requiredFields, errors };
}
