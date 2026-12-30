import { parseIsoDate } from './dates.js';
import { ErrorList, childPath, echo, indexPath } from './errors.js';
import { COMPARE_OPS, LIMITS, MAX_LIST, MAX_SECTIONS, SERVICE_KEYS } from './limits.js';
import { fieldId, isValid, optionCode, otherId } from './leaf.js';
import type { FieldRecord, SchemaState } from './condition-schema.js';
import { INVALID, isSnapObject } from './snapshot.js';
import type { Snap, SnapObject } from './snapshot.js';

/** A field for the loop search: its id, the path of its "show field if", and the fields it names. */
export interface FieldNode {
  id: string;
  path: string;
  refs: string[];
}

interface FieldInfo {
  record: FieldRecord;
  options: Set<string> | null;
}

type FieldIndex = Map<string, FieldInfo>;

/** The field types for which each operator of a condition is allowed. */
const OP_TYPES = new Map<string, readonly string[]>([
  ['eq', ['pick_list', 'yes_no', 'number', 'date']],
  ['ne', ['pick_list', 'yes_no', 'number', 'date']],
  ['in', ['pick_list']],
  ['not_in', ['pick_list']],
  ['gt', ['number', 'date']],
  ['gte', ['number', 'date']],
  ['lt', ['number', 'date']],
  ['lte', ['number', 'date']],
  ['is_true', ['yes_no']],
  ['is_set', ['text', 'number', 'pick_list', 'date', 'yes_no']],
]);
/** The field types that a cross-field rule can compare, for all 6 operators. */
const CROSS_FIELD_TYPES: readonly string[] = ['number', 'date'];

/** The list at `key`. A list longer than `max` has its own error, so it gives `null`. */
function listAt(node: Snap | undefined, key: string, max: number): Snap[] | null {
  if (!isSnapObject(node)) {
    return null;
  }
  const list = node[key];
  return Array.isArray(list) && list.length <= max ? list : null;
}

function objectAt(node: Snap | undefined, key: string): SnapObject | null {
  if (!isSnapObject(node)) {
    return null;
  }
  const child = node[key];
  return isSnapObject(child) ? child : null;
}

/** The text at `key` when it has the form of an id for `schema`, else `null`. */
function idAt(node: SnapObject, key: string, schema: Parameters<typeof isValid>[0]): string | null {
  const value = node[key];
  return typeof value === 'string' && isValid(schema, value) ? value : null;
}

/**
 * Gives `duplicate_id` for each entry whose `key` was in an entry before it. Gives the ids that
 * are valid.
 */
function checkDuplicates(
  list: Snap[] | null,
  path: string,
  key: string,
  schema: Parameters<typeof isValid>[0],
  errors: ErrorList,
): Set<string> {
  const seen = new Set<string>();
  list?.forEach((entry, index) => {
    if (!isSnapObject(entry)) {
      return;
    }
    const id = idAt(entry, key, schema);
    if (id === null) {
      return;
    }
    if (seen.has(id)) {
      errors.add(childPath(indexPath(path, index), key), 'duplicate_id', { id });
    }
    seen.add(id);
  });
  return seen;
}

function optionsOf(record: FieldRecord, errors: ErrorList): Set<string> {
  const path = childPath(record.path, 'options');
  return checkDuplicates(
    listAt(record.node, 'options', LIMITS.options),
    path,
    'code',
    optionCode,
    errors,
  );
}

/** Makes the index of the fields. The first field with an id wins. */
function indexFields(state: SchemaState): FieldIndex {
  const index: FieldIndex = new Map();
  for (const record of state.fields) {
    const options = record.type === 'pick_list' ? optionsOf(record, state.errors) : null;
    if (record.id === null) {
      continue;
    }
    if (index.has(record.id)) {
      state.errors.add(childPath(record.path, 'id'), 'duplicate_id', { id: record.id });
    } else {
      index.set(record.id, { record, options });
    }
  }
  return index;
}

function checkSections(root: SnapObject, state: SchemaState): void {
  const sections = listAt(root.form, 'sections', MAX_SECTIONS);
  const ids = checkDuplicates(sections, 'form.sections', 'id', otherId, state.errors);
  const complete = sections?.every(
    (entry) => isSnapObject(entry) && idAt(entry, 'id', otherId) !== null,
  );
  if (complete !== true) {
    return;
  }
  for (const record of state.fields) {
    if (record.type === null) {
      continue;
    }
    const section = idAt(record.node, 'section', otherId);
    if (section !== null && !ids.has(section)) {
      state.errors.add(childPath(record.path, 'section'), 'invalid_value');
    }
  }
}

/** Checks the id that a reference names. Gives its field, or `null` with an error. */
function lookup(index: FieldIndex, id: string, path: string, errors: ErrorList): FieldInfo | null {
  const info = index.get(id);
  if (info === undefined) {
    errors.add(path, 'unknown_field', { field: id });
    return null;
  }
  return info;
}

function checkCrossFieldRules(root: SnapObject, index: FieldIndex, state: SchemaState): void {
  const path = 'form.crossFieldRules';
  const list = listAt(root.form, 'crossFieldRules', MAX_LIST);
  checkDuplicates(list, path, 'id', otherId, state.errors);
  list?.forEach((entry, position) => {
    if (!isSnapObject(entry) || typeof entry.op !== 'string' || !COMPARE_OPS.includes(entry.op)) {
      return;
    }
    const at = indexPath(path, position);
    const left = idAt(entry, 'left', fieldId);
    const right = idAt(entry, 'right', fieldId);
    const leftInfo =
      left === null ? null : lookup(index, left, childPath(at, 'left'), state.errors);
    const rightInfo =
      right === null ? null : lookup(index, right, childPath(at, 'right'), state.errors);
    const leftType = leftInfo?.record.type ?? null;
    const rightType = rightInfo?.record.type ?? null;
    const allowed = CROSS_FIELD_TYPES;
    let leftFits = true;
    if (leftType !== null && !allowed.includes(leftType)) {
      state.errors.add(childPath(at, 'left'), 'invalid_value');
      leftFits = false;
    } else if (leftType !== null && rightType !== null && leftType !== rightType) {
      state.errors.add(childPath(at, 'right'), 'invalid_value');
    }
    if (entry.offset !== undefined && leftFits && leftType !== null && leftType !== 'number') {
      state.errors.add(childPath(at, 'offset'), 'invalid_value');
    }
  });
}

/** Checks that a reference names a field of the given type. */
function checkTypedReference(
  node: SnapObject,
  key: string,
  path: string,
  index: FieldIndex,
  check: (record: FieldRecord) => boolean,
  errors: ErrorList,
): void {
  const id = idAt(node, key, fieldId);
  if (id === null) {
    return;
  }
  const at = childPath(path, key);
  const info = lookup(index, id, at, errors);
  if (info !== null && info.record.type !== null && !check(info.record)) {
    errors.add(at, 'invalid_value');
  }
}

function isWholeNumber(record: FieldRecord): boolean {
  return record.type === 'number' && record.node.decimals === 0;
}

function checkAge(root: SnapObject, index: FieldIndex, state: SchemaState): void {
  const age = objectAt(root, 'age');
  if (age === null) {
    return;
  }
  checkTypedReference(
    age,
    'birthDateField',
    'age',
    index,
    (record) => record.type === 'date',
    state.errors,
  );
  const bandsPath = 'age.bands';
  const bands = listAt(age, 'bands', MAX_LIST);
  checkDuplicates(bands, bandsPath, 'id', otherId, state.errors);
  bands?.forEach((band, position) => {
    const serviceFields = objectAt(band, 'serviceFields');
    if (serviceFields === null) {
      return;
    }
    const at = childPath(indexPath(bandsPath, position), 'serviceFields');
    for (const key of SERVICE_KEYS) {
      checkTypedReference(serviceFields, key, at, index, isWholeNumber, state.errors);
    }
  });
}

/**
 * R1-87 planner decision P1: the field of each entry of `profileAreas` is a yes_no field of the
 * form, and no 2 entries have the same field. A duplicate field gets no second check.
 */
function checkProfileAreaFields(root: SnapObject, index: FieldIndex, state: SchemaState): void {
  const list = listAt(root, 'profileAreas', MAX_LIST);
  const seen = new Set<string>();
  list?.forEach((entry, position) => {
    if (!isSnapObject(entry)) {
      return;
    }
    const id = idAt(entry, 'field', fieldId);
    if (id === null) {
      return;
    }
    const at = childPath(indexPath('profileAreas', position), 'field');
    if (seen.has(id)) {
      state.errors.add(at, 'duplicate');
      return;
    }
    seen.add(id);
    const info = lookup(index, id, at, state.errors);
    if (info !== null && info.record.type !== null && info.record.type !== 'yes_no') {
      state.errors.add(at, 'not_yes_no');
    }
  });
}

/** R1-153: the types of a detail field of a document. */
const DETAIL_TYPES: readonly string[] = ['text', 'date'];

/** The section of a field, or `null` when its form is wrong (that has its own error). */
function sectionOf(record: FieldRecord): string | null {
  return idAt(record.node, 'section', otherId);
}

/**
 * R1-153: each entry of `details` of a document names a text or date field, and a field is a detail
 * 1 time only. All detail fields are in 1 section, and each field of this section is a detail: the
 * pages show the section with the documents, not as a step.
 */
function checkDetails(root: SnapObject, index: FieldIndex, state: SchemaState): void {
  const details = new Set<string>();
  let section = null as string | null;
  listAt(root, 'documents', MAX_LIST)?.forEach((document, position) => {
    const path = childPath(indexPath('documents', position), 'details');
    listAt(document, 'details', MAX_LIST)?.forEach((id, at) => {
      if (typeof id !== 'string' || !isValid(fieldId, id)) {
        return;
      }
      const entryPath = indexPath(path, at);
      if (details.has(id)) {
        state.errors.add(entryPath, 'duplicate');
        return;
      }
      details.add(id);
      const record = lookup(index, id, entryPath, state.errors)?.record;
      if (record === undefined || record.type === null) {
        return;
      }
      if (!DETAIL_TYPES.includes(record.type)) {
        state.errors.add(entryPath, 'not_text_or_date');
        return;
      }
      const own = sectionOf(record);
      section ??= own;
      if (own !== null && own !== section) {
        state.errors.add(entryPath, 'details_in_two_sections');
      }
    });
  });
  if (section === null) {
    return;
  }
  for (const record of state.fields) {
    if (record.id !== null && !details.has(record.id) && sectionOf(record) === section) {
      state.errors.add(childPath(record.path, 'section'), 'not_a_detail');
    }
  }
}

/**
 * R1-93: `limitBy` of a pick_list names another pick_list. Each code of `allowedFor` of its options
 * is an option of that pick_list. `allowedFor` needs `limitBy`. A wrong form of a key has an error
 * of the schema, so it gets no check here.
 */
function checkLimits(index: FieldIndex, state: SchemaState): void {
  for (const record of state.fields) {
    if (record.type !== 'pick_list') {
      continue;
    }
    const limit = limitOf(record, index, state.errors);
    const path = childPath(record.path, 'options');
    listAt(record.node, 'options', LIMITS.options)?.forEach((entry, position) => {
      if (!isSnapObject(entry) || !Array.isArray(entry.allowedFor)) {
        return;
      }
      const at = childPath(indexPath(path, position), 'allowedFor');
      if (limit === undefined) {
        state.errors.add(at, 'invalid_value');
        return;
      }
      if (limit === null) {
        return;
      }
      entry.allowedFor.forEach((code, codeAt) => {
        if (typeof code !== 'string' || !isValid(optionCode, code) || limit.options.has(code)) {
          return;
        }
        const text = echo(code);
        state.errors.add(
          indexPath(at, codeAt),
          'unknown_option',
          text === undefined ? { field: limit.id } : { field: limit.id, value: text },
        );
      });
    });
  }
}

/**
 * The pick_list that `limitBy` of the record names. `undefined` when the record has no `limitBy`;
 * `null` when it has an error (or a wrong form).
 */
function limitOf(
  record: FieldRecord,
  index: FieldIndex,
  errors: ErrorList,
): { id: string; options: Set<string> } | null | undefined {
  if (record.node.limitBy === undefined) {
    return undefined;
  }
  const id = idAt(record.node, 'limitBy', fieldId);
  if (id === null) {
    return null;
  }
  const at = childPath(record.path, 'limitBy');
  const info = lookup(index, id, at, errors);
  if (info === null) {
    return null;
  }
  if (info.record === record || info.record.type !== 'pick_list' || info.options === null) {
    errors.add(at, 'invalid_value');
    return null;
  }
  return { id, options: info.options };
}

/** Checks the value of a leaf that compares a field with `value`. */
function checkValue(
  node: SnapObject,
  path: string,
  fieldName: string,
  info: FieldInfo,
  errors: ErrorList,
): void {
  const at = childPath(path, 'value');
  const value = node.value;
  if (value === INVALID) {
    return;
  }
  switch (info.record.type) {
    case 'pick_list': {
      if (typeof value !== 'string') {
        errors.add(at, 'invalid_value');
      } else if (info.options?.has(value) !== true) {
        const text = echo(value);
        errors.add(
          at,
          'unknown_option',
          text === undefined ? { field: fieldName } : { field: fieldName, value: text },
        );
      }
      break;
    }
    case 'yes_no':
      if (typeof value !== 'boolean') {
        errors.add(at, 'invalid_value');
      }
      break;
    case 'number':
      if (typeof value !== 'number') {
        errors.add(at, 'invalid_value');
      }
      break;
    default:
      if (typeof value !== 'string') {
        errors.add(at, 'invalid_value');
      } else if (parseIsoDate(value) === null) {
        errors.add(at, 'invalid_date');
      }
      break;
  }
}

/** Checks the codes of the leaf `in` or `not_in`: each must be an option, with no repeat. */
function checkValues(
  node: SnapObject,
  path: string,
  fieldName: string,
  info: FieldInfo,
  errors: ErrorList,
): void {
  const at = childPath(path, 'values');
  const seen = new Set<string>();
  listAt(node, 'values', LIMITS.options)?.forEach((value, position) => {
    if (typeof value !== 'string') {
      return;
    }
    const valueAt = indexPath(at, position);
    const text = echo(value);
    if (info.options?.has(value) !== true) {
      errors.add(
        valueAt,
        'unknown_option',
        text === undefined ? { field: fieldName } : { field: fieldName, value: text },
      );
    } else if (seen.has(value)) {
      errors.add(valueAt, 'duplicate_id', { id: value });
    }
    seen.add(value);
  });
}

/** Checks 1 leaf condition against the index. */
function checkLeaf(node: SnapObject, path: string, index: FieldIndex, errors: ErrorList): void {
  const fieldName = idAt(node, 'field', fieldId);
  const op = node.op;
  if (fieldName === null || typeof op !== 'string') {
    return;
  }
  const info = lookup(index, fieldName, childPath(path, 'field'), errors);
  const type = info?.record.type ?? null;
  if (info === null || type === null) {
    return;
  }
  if (OP_TYPES.get(op)?.includes(type) !== true) {
    errors.add(childPath(path, 'op'), 'invalid_value');
    return;
  }
  if (op === 'in' || op === 'not_in') {
    checkValues(node, path, fieldName, info, errors);
  } else if (op !== 'is_true' && op !== 'is_set') {
    checkValue(node, path, fieldName, info, errors);
  }
}

/** Checks the leaves of the accepted conditions in one loop with a stack. */
function checkConditions(index: FieldIndex, state: SchemaState): void {
  for (const condition of state.conditions) {
    const stack = [{ node: condition.node, path: condition.path }];
    for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
      const { node, path } = item;
      if (node.op === 'not' && isSnapObject(node.of)) {
        stack.push({ node: node.of, path: childPath(path, 'of') });
      } else if (node.op === 'all' || node.op === 'any') {
        const children = listAt(node, 'of', Infinity) ?? [];
        for (let position = children.length - 1; position >= 0; position -= 1) {
          const child = children[position];
          if (isSnapObject(child)) {
            stack.push({ node: child, path: indexPath(childPath(path, 'of'), position) });
          }
        }
      } else {
        checkLeaf(node, path, index, state.errors);
      }
    }
  }
}

/** The field ids of a condition, in the order of the text. No repeat. */
function referencesOf(condition: Snap | undefined): string[] {
  const refs = new Set<string>();
  const stack: Snap[] = condition === undefined ? [] : [condition];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (!isSnapObject(node)) {
      continue;
    }
    if (node.op === 'not') {
      stack.push(node.of ?? null);
    } else if (node.op === 'all' || node.op === 'any') {
      const children = listAt(node, 'of', Infinity) ?? [];
      for (let position = children.length - 1; position >= 0; position -= 1) {
        stack.push(children[position] ?? null);
      }
    } else if (typeof node.field === 'string') {
      refs.add(node.field);
    }
  }
  return [...refs];
}

function fieldNodes(index: FieldIndex): FieldNode[] {
  const nodes: FieldNode[] = [];
  for (const [id, info] of index) {
    const { record } = info;
    nodes.push({
      id,
      path: childPath(record.path, 'showIf'),
      refs: record.type === null ? [] : referencesOf(record.node.showIf),
    });
  }
  return nodes;
}

interface Frame {
  at: number;
  next: number;
}

/**
 * Finds each loop of "show field if" references. The search is a depth-first search with an
 * explicit stack. Each field is new (0), on the stack (1) or done (2). A reference to a field on
 * the stack closes a loop. The loop starts at its field with the lowest index and ends with that
 * field again. The error is at the "show field if" of that field.
 */
export function findCycles(fields: FieldNode[], errors: ErrorList): void {
  const position = new Map<string, number>();
  fields.forEach((field, at) => {
    if (!position.has(field.id)) {
      position.set(field.id, at);
    }
  });
  const marks: number[] = fields.map(() => 0);
  for (let start = 0; start < fields.length; start += 1) {
    if (marks[start] !== 0) {
      continue;
    }
    marks[start] = 1;
    const stack: Frame[] = [{ at: start, next: 0 }];
    for (let frame = stack.at(-1); frame !== undefined; frame = stack.at(-1)) {
      const ref = fields[frame.at]?.refs[frame.next];
      if (ref === undefined) {
        marks[frame.at] = 2;
        stack.pop();
        continue;
      }
      frame.next += 1;
      const target = position.get(ref);
      if (target === undefined) {
        continue;
      }
      if (marks[target] === 0) {
        marks[target] = 1;
        stack.push({ at: target, next: 0 });
      } else if (marks[target] === 1) {
        const members = stack.slice(stack.findIndex((entry) => entry.at === target));
        const lowest = members.reduce((best, entry, offset) => {
          const bestAt = members[best]?.at ?? 0;
          return entry.at < bestAt ? offset : best;
        }, 0);
        const turned = [...members.slice(lowest), ...members.slice(0, lowest)];
        const cycle = turned.map((entry) => fields[entry.at]?.id ?? '');
        cycle.push(cycle[0] ?? '');
        errors.add(fields[turned[0]?.at ?? 0]?.path ?? '', 'cycle', { cycle });
      }
    }
  }
}

function checkDuplicatesOfLists(config: SnapObject, state: SchemaState): void {
  const { errors } = state;
  checkDuplicates(
    listAt(config.eligibility, 'rules', MAX_LIST),
    'eligibility.rules',
    'id',
    otherId,
    errors,
  );
  checkDuplicates(listAt(config.fee, 'rows', MAX_LIST), 'fee.rows', 'id', otherId, errors);
  checkDuplicates(listAt(config, 'documents', MAX_LIST), 'documents', 'id', otherId, errors);
}

/**
 * The reference pass. It runs after the structure pass. It checks the ids of each list, each
 * reference to a field, the operator and the value of each leaf against the type of its field,
 * and the loops of "show field if" references. A reference to an unknown field gives only that
 * 1 error.
 */
export function checkReferences(config: Snap, state: SchemaState): void {
  if (!isSnapObject(config)) {
    return;
  }
  const index = indexFields(state);
  checkDuplicatesOfLists(config, state);
  if (state.fields.length === 0) {
    return;
  }
  checkSections(config, state);
  checkCrossFieldRules(config, index, state);
  checkAge(config, index, state);
  checkProfileAreaFields(config, index, state);
  checkLimits(index, state);
  checkDetails(config, index, state);
  checkConditions(index, state);
  findCycles(fieldNodes(index), state.errors);
}
