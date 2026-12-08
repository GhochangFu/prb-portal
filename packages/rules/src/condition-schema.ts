import { ErrorList, childPath, echo, indexPath } from './errors.js';
import { checkKeys, fieldId, isValid } from './leaf.js';
import { CONDITION_OPS, LIMITS } from './limits.js';
import { INVALID, TOO_DEEP, TOO_LARGE, isSnapObject } from './snapshot.js';
import type { Snap, SnapObject } from './snapshot.js';

/** A condition that passed the structure check. The reference pass reads these. */
export interface ConditionRef {
  node: SnapObject;
  path: string;
}

/** A field that the structure pass found. `id` and `type` are `null` when they are not valid. */
export interface FieldRecord {
  index: number;
  path: string;
  id: string | null;
  type: string | null;
  node: SnapObject;
}

/** The state of one `parseRuleConfig` call. */
export interface SchemaState {
  errors: ErrorList;
  /** The number of condition nodes in the conditions that the call accepted. */
  conditionCount: number;
  /** The conditions without a structure error, in the order of the check. */
  conditions: ConditionRef[];
  fields: FieldRecord[];
}

const KEYS_COMPARE = ['op', 'field', 'value'] as const;
const KEYS_LIST = ['op', 'field', 'values'] as const;
const KEYS_FLAG = ['op', 'field'] as const;
const KEYS_GROUP = ['op', 'of'] as const;

interface Item {
  node: Snap;
  path: string;
  depth: number;
}

type Failure = 'too_deep' | 'too_large' | null;

function checkField(node: SnapObject, path: string, errors: ErrorList): void {
  if (node.field !== INVALID && !isValid(fieldId, node.field)) {
    errors.add(childPath(path, 'field'), 'invalid_value');
  }
}

function checkValue(node: SnapObject, path: string, errors: ErrorList): void {
  const value = node.value;
  if (
    value !== INVALID &&
    typeof value !== 'string' &&
    typeof value !== 'number' &&
    typeof value !== 'boolean'
  ) {
    errors.add(childPath(path, 'value'), 'invalid_value');
  }
}

function checkValues(node: SnapObject, path: string, errors: ErrorList): void {
  const at = childPath(path, 'values');
  const values = node.values;
  if (values === TOO_LARGE) {
    errors.add(at, 'too_large', { max: LIMITS.options });
    return;
  }
  if (!Array.isArray(values) || values.length === 0) {
    if (values !== INVALID) {
      errors.add(at, 'invalid_value');
    }
    return;
  }
  if (values.length > LIMITS.options) {
    errors.add(at, 'too_large', { max: LIMITS.options });
    return;
  }
  values.forEach((entry, index) => {
    if (typeof entry !== 'string') {
      if (entry !== INVALID) {
        errors.add(indexPath(at, index), 'invalid_value');
      }
    }
  });
}

/** Checks the condition node `node` and pushes its children. Gives a failure for the whole tree. */
function checkNode(item: Item, local: ErrorList, stack: Item[]): Failure {
  const { node, path, depth } = item;
  if (node === TOO_DEEP) {
    return 'too_deep';
  }
  if (node === TOO_LARGE) {
    return 'too_large';
  }
  if (node === INVALID) {
    return null;
  }
  if (!isSnapObject(node)) {
    local.add(path, 'invalid_value');
    return null;
  }
  const opAt = childPath(path, 'op');
  const op = node.op;
  if (typeof op !== 'string') {
    if (op !== INVALID) {
      local.add(opAt, 'invalid_value');
    }
    return null;
  }
  if (!CONDITION_OPS.includes(op)) {
    const text = echo(op);
    local.add(opAt, 'unknown_part', text === undefined ? {} : { value: text });
    return null;
  }
  switch (op) {
    case 'all':
    case 'any':
    case 'not': {
      checkKeys(node, KEYS_GROUP, path, local);
      if (depth + 1 > LIMITS.conditionDepth) {
        return 'too_deep';
      }
      const ofAt = childPath(path, 'of');
      const of = node.of;
      if (op === 'not') {
        if (of === undefined || Array.isArray(of)) {
          local.add(ofAt, 'invalid_value');
        } else {
          stack.push({ node: of, path: ofAt, depth: depth + 1 });
        }
        return null;
      }
      if (of === TOO_LARGE) {
        return 'too_large';
      }
      if (!Array.isArray(of) || of.length === 0) {
        if (of !== INVALID) {
          local.add(ofAt, 'invalid_value');
        }
        return null;
      }
      for (let index = of.length - 1; index >= 0; index -= 1) {
        stack.push({ node: of[index] ?? INVALID, path: indexPath(ofAt, index), depth: depth + 1 });
      }
      return null;
    }
    case 'in':
    case 'not_in':
      checkKeys(node, KEYS_LIST, path, local);
      checkField(node, path, local);
      checkValues(node, path, local);
      return null;
    case 'is_true':
    case 'is_set':
      checkKeys(node, KEYS_FLAG, path, local);
      checkField(node, path, local);
      return null;
    default:
      checkKeys(node, KEYS_COMPARE, path, local);
      checkField(node, path, local);
      checkValue(node, path, local);
      return null;
  }
}

/**
 * Checks the structure of 1 condition in one loop with a stack. A chain of more than 16 `all`,
 * `any` and `not` nodes gives 1 `too_deep` at the root of the condition. A condition that takes
 * the count of all conditions above 20,000 gives 1 `too_large` there. In these 2 cases the other
 * errors of the condition are dropped and its nodes are not counted.
 */
export function checkCondition(node: Snap, path: string, state: SchemaState): void {
  const local = new ErrorList();
  const room = LIMITS.conditionNodes - state.conditionCount;
  const stack: Item[] = [{ node, path, depth: 0 }];
  let count = 0;
  let failure: Failure = null;
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    count += 1;
    if (count > room) {
      failure = 'too_large';
    } else {
      failure = checkNode(item, local, stack);
    }
    if (failure !== null) {
      break;
    }
  }
  if (failure === 'too_deep') {
    state.errors.add(path, 'too_deep', { max: LIMITS.conditionDepth });
    return;
  }
  if (failure === 'too_large') {
    state.errors.add(path, 'too_large', { max: LIMITS.conditionNodes });
    return;
  }
  state.conditionCount += count;
  if (local.size === 0 && isSnapObject(node)) {
    state.conditions.push({ node, path });
  }
  state.errors.merge(local);
}
