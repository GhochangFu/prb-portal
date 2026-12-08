import { describe, expect, it } from 'vitest';
import { parseRuleConfig } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import {
  bandOf,
  fieldConfig,
  fieldOf,
  listOf,
  localText,
  objectOf,
  rowOf,
  s1,
  smallConfig,
} from './support/fixtures.js';

/** Calls `parseRuleConfig` and gives the whole result. */
function resultOf(input: unknown): unknown {
  return parseRuleConfig(input);
}

/** Calls `parseRuleConfig` and gives the errors. The list is empty when the result is ok. */
function errorsOf(input: unknown): unknown[] {
  const result = parseRuleConfig(input);
  return result.ok ? [] : result.errors;
}

function error(path: string, code: string, params: Record<string, unknown> = {}): unknown {
  return { path, code, params };
}

function fieldsOf(config: JsonObject): JsonObject[] {
  return listOf(objectOf(config, 'form'), 'fields');
}

function rulesOf(config: JsonObject): JsonObject[] {
  return listOf(objectOf(config, 'eligibility'), 'rules');
}

function crossOf(config: JsonObject): JsonObject[] {
  return listOf(objectOf(config, 'form'), 'crossFieldRules');
}

/** A copy of a node. */
function copyOf<T>(node: T): T {
  return JSON.parse(JSON.stringify(node)) as T;
}

function yesNo(id: string, extra: JsonObject = {}): JsonObject {
  return fieldConfig(id, 'main', 'yes_no', localText('Flag', 'পতাকা'), false, extra);
}

describe('TC-R1-09-02 refuses an unknown part', () => {
  it('TC-R1-09-02 gives 1 error for an unknown operator', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = { op: 'matches', field: 'gender', value: 'F' };
    });
    expect(resultOf(config)).toEqual({
      ok: false,
      errors: [error('form.fields[5].showIf.op', 'unknown_part', { value: 'matches' })],
    });
  });
});

describe('TC-R1-09-03 does not reach Object.prototype', () => {
  const names = ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf'];

  it.each(names)('TC-R1-09-03 refuses the operator %s', (name) => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = { op: name, field: 'gender', value: 'F' };
    });
    expect(resultOf(config)).toEqual({
      ok: false,
      errors: [error('form.fields[5].showIf.op', 'unknown_part', { value: name })],
    });
  });

  it.each(names)('TC-R1-09-03 refuses the kind %s', (name) => {
    const config = s1((c) => {
      (rulesOf(c)[0] as JsonObject).kind = name;
    });
    expect(resultOf(config)).toEqual({
      ok: false,
      errors: [error('eligibility.rules[0].kind', 'unknown_part', { value: name })],
    });
  });
});

describe('TC-R1-09-04 has no SQL text and no procedure name', () => {
  it('TC-R1-09-04 (a) refuses the kind sql', () => {
    const config = s1((c) => {
      rulesOf(c).push({ id: 'doc_rule', kind: 'sql', where: "CasteID in ('B','A')" });
    });
    expect(errorsOf(config)).toEqual([
      error('eligibility.rules[2].kind', 'unknown_part', { value: 'sql' }),
    ]);
  });

  it('TC-R1-09-04 (b) refuses a procedure name in the age part', () => {
    const config = s1((c) => {
      objectOf(c, 'age').validateProc = 'Get_ValidateDOB_WBPCons24';
    });
    expect(errorsOf(config)).toEqual([error('age.validateProc', 'unknown_key')]);
  });

  it('TC-R1-09-04 (c) refuses SQL text in a document', () => {
    const config = s1((c) => {
      (listOf(c, 'documents')[0] as JsonObject).requiredIfSql = 'exists(select 1)';
    });
    expect(errorsOf(config)).toEqual([error('documents[0].requiredIfSql', 'unknown_key')]);
  });
});

describe('TC-R1-09-05 refuses a reference to an unknown field', () => {
  it('TC-R1-09-05 gives 6 errors in the order of the paths', () => {
    const config = s1((c) => {
      const husband = fieldOf(c, 'husband_name').showIf as JsonObject;
      ((husband.of as JsonObject[])[0] as JsonObject).field = 'gendr';
      ((rulesOf(c)[0] as JsonObject).check as JsonObject).field = 'gendr';
      (rowOf(c, 'F1').when as JsonObject).field = 'gendr';
      ((listOf(c, 'documents')[0] as JsonObject).requiredIf as JsonObject).field = 'gendr';
      (crossOf(c)[0] as JsonObject).left = 'gendr';
      objectOf(c, 'age').birthDateField = 'dob';
    });
    expect(errorsOf(config)).toEqual([
      error('age.birthDateField', 'unknown_field', { field: 'dob' }),
      error('documents[0].requiredIf.field', 'unknown_field', { field: 'gendr' }),
      error('eligibility.rules[0].check.field', 'unknown_field', { field: 'gendr' }),
      error('fee.rows[0].when.field', 'unknown_field', { field: 'gendr' }),
      error('form.crossFieldRules[0].left', 'unknown_field', { field: 'gendr' }),
      error('form.fields[5].showIf.of[0].field', 'unknown_field', { field: 'gendr' }),
    ]);
  });

  it('TC-R1-09-05 (more) checks the right side, the service fields and the leaf of a list', () => {
    const config = s1((c) => {
      (crossOf(c)[1] as JsonObject).right = 'nothing';
      const fields = bandOf(c, 'ex_hv').serviceFields as JsonObject;
      fields.days = 'no_days';
      (rowOf(c, 'F2').when as JsonObject).field = 'no_list';
    });
    expect(errorsOf(config)).toEqual([
      error('age.bands[1].serviceFields.days', 'unknown_field', { field: 'no_days' }),
      error('fee.rows[1].when.field', 'unknown_field', { field: 'no_list' }),
      error('form.crossFieldRules[1].right', 'unknown_field', { field: 'nothing' }),
    ]);
  });
});

describe('TC-R1-09-06 refuses a field that refers to itself', () => {
  it('TC-R1-09-06 gives 1 cycle error', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = { op: 'is_set', field: 'husband_name' };
    });
    expect(resultOf(config)).toEqual({
      ok: false,
      errors: [
        error('form.fields[5].showIf', 'cycle', { cycle: ['husband_name', 'husband_name'] }),
      ],
    });
  });
});

describe('TC-R1-09-07 refuses a loop', () => {
  it('TC-R1-09-07 starts the loop at the first field', () => {
    const config = smallConfig([
      yesNo('a', { showIf: { op: 'is_true', field: 'c' } }),
      yesNo('b', { showIf: { op: 'is_true', field: 'a' } }),
      yesNo('c', { showIf: { op: 'is_true', field: 'b' } }),
    ]);
    expect(errorsOf(config)).toEqual([
      error('form.fields[0].showIf', 'cycle', { cycle: ['a', 'c', 'b', 'a'] }),
    ]);
  });

  it('TC-R1-09-07 refuses a loop of 200 fields with no RangeError', () => {
    const fields: JsonObject[] = [];
    for (let index = 1; index <= 200; index += 1) {
      const next = index === 200 ? 1 : index + 1;
      fields.push(
        yesNo(`f${String(index)}`, { showIf: { op: 'is_true', field: `f${String(next)}` } }),
      );
    }
    const config = smallConfig(fields);
    const first = errorsOf(config) as { path: string; code: string; params: { cycle: string[] } }[];
    expect(first).toHaveLength(1);
    expect(first[0]?.code).toBe('cycle');
    expect(first[0]?.path).toBe('form.fields[0].showIf');
    const cycle = first[0]?.params.cycle ?? [];
    expect(cycle).toHaveLength(201);
    expect(cycle[0]).toBe('f1');
    expect(cycle[200]).toBe('f1');
    expect(cycle[1]).toBe('f2');
    expect(errorsOf(config)).toEqual(first);
  });

  it('TC-R1-09-07 (more) gives 1 error for each loop and follows the text of the condition', () => {
    const config = smallConfig([
      yesNo('a', {
        showIf: {
          op: 'any',
          of: [
            { op: 'is_true', field: 'b' },
            { op: 'is_true', field: 'b' },
            { op: 'not', of: { op: 'is_true', field: 'c' } },
          ],
        },
      }),
      yesNo('b', { showIf: { op: 'is_true', field: 'a' } }),
      yesNo('c', { showIf: { op: 'is_true', field: 'a' } }),
      yesNo('d', { showIf: { op: 'is_true', field: 'e' } }),
      yesNo('e'),
    ]);
    expect(errorsOf(config)).toEqual([
      error('form.fields[0].showIf', 'cycle', { cycle: ['a', 'b', 'a'] }),
      error('form.fields[0].showIf', 'cycle', { cycle: ['a', 'c', 'a'] }),
    ]);
  });

  it('TC-R1-09-07 (more) accepts a chain of fields with no loop', () => {
    const fields: JsonObject[] = [yesNo('f0')];
    for (let index = 1; index < 300; index += 1) {
      fields.push(
        yesNo(`f${String(index)}`, { showIf: { op: 'is_true', field: `f${String(index - 1)}` } }),
      );
    }
    expect(parseRuleConfig(smallConfig(fields)).ok).toBe(true);
  });
});

describe('TC-R1-09-08 refuses a duplicate id', () => {
  it('TC-R1-09-08 gives 6 errors at the second entry', () => {
    const config = s1((c) => {
      fieldsOf(c).push(copyOf(fieldOf(c, 'religion')));
      const category = fieldOf(c, 'category');
      const options = category.options as JsonObject[];
      options.push(copyOf(options[1] as JsonObject));
      rulesOf(c).push(copyOf(rulesOf(c)[1] as JsonObject));
      const rows = listOf(objectOf(c, 'fee'), 'rows');
      rows.push(copyOf(rowOf(c, 'F1')));
      const documents = listOf(c, 'documents');
      documents.push(copyOf(documents[0] as JsonObject));
      const bands = listOf(objectOf(c, 'age'), 'bands');
      bands.push(copyOf(bandOf(c, 'ur')));
    });
    expect(errorsOf(config)).toEqual([
      error('age.bands[9].id', 'duplicate_id', { id: 'ur' }),
      error('documents[4].id', 'duplicate_id', { id: 'caste_cert' }),
      error('eligibility.rules[2].id', 'duplicate_id', { id: 'min_percent' }),
      error('fee.rows[2].id', 'duplicate_id', { id: 'F1' }),
      error('form.fields[24].id', 'duplicate_id', { id: 'religion' }),
      error('form.fields[7].options[5].code', 'duplicate_id', { id: 'SC' }),
    ]);
  });

  it('TC-R1-09-08 (more) checks the sections and the cross-field rules', () => {
    const config = s1((c) => {
      const sections = listOf(objectOf(c, 'form'), 'sections');
      sections.push(copyOf(sections[0] as JsonObject));
      crossOf(c).push(copyOf(crossOf(c)[0] as JsonObject));
    });
    expect(errorsOf(config)).toEqual([
      error('form.crossFieldRules[2].id', 'duplicate_id', { id: 'hs_after_x' }),
      error('form.sections[5].id', 'duplicate_id', { id: 'personal' }),
    ]);
  });

  it('TC-R1-09-08 (more) refuses a value twice in the list of a condition', () => {
    const config = s1((c) => {
      ((rulesOf(c)[0] as JsonObject).check as JsonObject).values = ['UR', 'SC', 'UR'];
    });
    expect(errorsOf(config)).toEqual([
      error('eligibility.rules[0].check.values[2]', 'duplicate_id', { id: 'UR' }),
    ]);
  });

  it('TC-R1-09-08 (more) uses the first field with an id for a reference', () => {
    const config = s1((c) => {
      const second = copyOf(fieldOf(c, 'gender'));
      second.type = 'date';
      delete second.options;
      fieldsOf(c).push(second);
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[24].id', 'duplicate_id', { id: 'gender' }),
    ]);
  });
});

describe('TC-R1-09-10 (option) refuses an unknown option code', () => {
  it('TC-R1-09-10 (a) gives unknown_option', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = { op: 'eq', field: 'category', value: 'OBC' };
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[5].showIf.value', 'unknown_option', { field: 'category', value: 'OBC' }),
    ]);
  });

  it('TC-R1-09-10 (more) checks each entry of a list of codes', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = {
        op: 'not_in',
        field: 'category',
        values: ['UR', 'XX', 'x'.repeat(70)],
      };
    });
    expect(errorsOf(config)).toEqual([
      error('form.fields[5].showIf.values[1]', 'unknown_option', {
        field: 'category',
        value: 'XX',
      }),
      error('form.fields[5].showIf.values[2]', 'unknown_option', { field: 'category' }),
    ]);
  });

  it('TC-R1-09-10 (more) refuses a value that is not text for a pick-list', () => {
    const config = s1((c) => {
      fieldOf(c, 'husband_name').showIf = { op: 'ne', field: 'category', value: 3 };
    });
    expect(errorsOf(config)).toEqual([error('form.fields[5].showIf.value', 'invalid_value')]);
  });
});

describe('TC-R1-09-11 checks the operator against the field type', () => {
  function withCondition(condition: JsonObject): JsonObject {
    return s1((c) => {
      fieldOf(c, 'husband_name').showIf = condition;
    });
  }

  it('TC-R1-09-11 (a) refuses gte on a pick-list', () => {
    const config = withCondition({ op: 'gte', field: 'category', value: 3 });
    expect(errorsOf(config)).toEqual([error('form.fields[5].showIf.op', 'invalid_value')]);
  });

  it('TC-R1-09-11 (b) refuses a date that is not ISO', () => {
    const config = withCondition({ op: 'eq', field: 'birth_date', value: '01/01/2000' });
    expect(errorsOf(config)).toEqual([error('form.fields[5].showIf.value', 'invalid_date')]);
  });

  it('TC-R1-09-11 (c) refuses is_true on a number', () => {
    const config = withCondition({ op: 'is_true', field: 'class_x_year' });
    expect(errorsOf(config)).toEqual([error('form.fields[5].showIf.op', 'invalid_value')]);
  });

  it('TC-R1-09-11 (d) refuses an eligibility check that is a group', () => {
    const config = s1((c) => {
      (rulesOf(c)[1] as JsonObject).check = {
        op: 'all',
        of: [
          { op: 'gte', field: 'class_x_percent', value: 35 },
          { op: 'lte', field: 'class_x_percent', value: 100 },
        ],
      };
    });
    expect(errorsOf(config)).toEqual([error('eligibility.rules[1].check', 'invalid_value')]);
  });

  it('TC-R1-09-11 refuses is_set as an eligibility check', () => {
    const config = s1((c) => {
      (rulesOf(c)[1] as JsonObject).check = { op: 'is_set', field: 'hs_year' };
    });
    expect(errorsOf(config)).toEqual([error('eligibility.rules[1].check', 'invalid_value')]);
  });

  it('TC-R1-09-11 allows each operator on its field types', () => {
    const conditions: JsonObject[] = [
      { op: 'eq', field: 'gender', value: 'F' },
      { op: 'ne', field: 'ews', value: true },
      { op: 'eq', field: 'class_x_year', value: 2016 },
      { op: 'eq', field: 'birth_date', value: '2000-02-29' },
      { op: 'in', field: 'category', values: ['UR'] },
      { op: 'gt', field: 'class_x_year', value: 2000 },
      { op: 'lte', field: 'birth_date', value: '2001-01-01' },
      { op: 'is_true', field: 'ews' },
      { op: 'is_set', field: 'full_name' },
      { op: 'is_set', field: 'category' },
    ];
    for (const condition of conditions) {
      expect(errorsOf(withCondition(condition))).toEqual([]);
    }
  });

  it('TC-R1-09-11 refuses the other pairs of operator and type', () => {
    const cases: [JsonObject, string][] = [
      [{ op: 'eq', field: 'full_name', value: 'a' }, 'op'],
      [{ op: 'in', field: 'ews', values: ['a'] }, 'op'],
      [{ op: 'gt', field: 'ews', value: true }, 'op'],
      [{ op: 'lt', field: 'full_name', value: 'a' }, 'op'],
      [{ op: 'is_true', field: 'birth_date' }, 'op'],
      [{ op: 'eq', field: 'ews', value: 'yes' }, 'value'],
      [{ op: 'eq', field: 'class_x_year', value: '2016' }, 'value'],
      [{ op: 'eq', field: 'birth_date', value: 20000101 }, 'value'],
      [{ op: 'eq', field: 'birth_date', value: '2001-02-29' }, 'value'],
    ];
    for (const [condition, key] of cases) {
      const errors = errorsOf(withCondition(condition)) as { path: string }[];
      expect(errors).toHaveLength(1);
      expect(errors[0]?.path).toBe(`form.fields[5].showIf.${key}`);
    }
  });

  it('TC-R1-09-11 (band) needs serviceFields for a band with a service length', () => {
    const config = s1((c) => {
      delete bandOf(c, 'ex_hv').serviceFields;
    });
    expect(errorsOf(config)).toEqual([error('age.bands[1].serviceFields', 'invalid_value')]);
  });

  it('TC-R1-09-11 (cross) refuses a number against a date', () => {
    const config = s1((c) => {
      (crossOf(c)[0] as JsonObject).right = 'birth_date';
    });
    expect(errorsOf(config)).toEqual([error('form.crossFieldRules[0].right', 'invalid_value')]);
  });

  it('TC-R1-09-11 (cross) refuses a type that the operator does not allow', () => {
    const config = s1((c) => {
      Object.assign(crossOf(c)[0] as JsonObject, { left: 'full_name', right: 'name_bn' });
    });
    expect(errorsOf(config)).toEqual([error('form.crossFieldRules[0].left', 'invalid_value')]);
  });

  it.each([
    ['gender', 'gender'],
    ['ews', 'ews'],
  ])('TC-R1-09-11 (cross) refuses eq on 2 %s fields (number or date only)', (left, right) => {
    const config = s1((c) => {
      Object.assign(crossOf(c)[1] as JsonObject, { op: 'eq', left, right });
    });
    expect(errorsOf(config)).toEqual([error('form.crossFieldRules[1].left', 'invalid_value')]);
  });

  it('TC-R1-09-11 (cross) refuses a pick_list field against a number for ne', () => {
    const config = s1((c) => {
      Object.assign(crossOf(c)[1] as JsonObject, { op: 'ne', left: 'gender', right: 'hs_year' });
    });
    expect(errorsOf(config)).toEqual([error('form.crossFieldRules[1].left', 'invalid_value')]);
  });

  it('TC-R1-09-11 (cross) allows an offset only for number fields', () => {
    const config = s1((c) => {
      (crossOf(c)[1] as JsonObject).offset = 1;
    });
    expect(errorsOf(config)).toEqual([error('form.crossFieldRules[1].offset', 'invalid_value')]);
  });

  it('TC-R1-09-11 (reserved) refuses the engine rule ids', () => {
    const config = s1((c) => {
      rulesOf(c).push({
        id: 'age',
        kind: 'condition',
        check: { op: 'gte', field: 'class_x_percent', value: 1 },
      });
    });
    expect(errorsOf(config)).toEqual([
      error('eligibility.rules[2].id', 'reserved_id', { id: 'age' }),
    ]);
  });

  it('TC-R1-09-11 (section) refuses a field with an unknown section', () => {
    const config = s1((c) => {
      fieldsOf(c)[0] = { ...fieldOf(c, 'full_name'), section: 'nowhere' };
    });
    expect(errorsOf(config)).toEqual([error('form.fields[0].section', 'invalid_value')]);
  });

  it('TC-R1-09-11 (age) needs a date field for the birth date', () => {
    const config = s1((c) => {
      objectOf(c, 'age').birthDateField = 'gender';
    });
    expect(errorsOf(config)).toEqual([error('age.birthDateField', 'invalid_value')]);
  });

  it('TC-R1-09-11 (age) needs whole-number fields for the service length', () => {
    const config = s1((c) => {
      const fields = bandOf(c, 'ex_hv').serviceFields as JsonObject;
      fields.years = 'full_name';
      fields.months = 'class_x_percent';
      fieldOf(c, 'service_days').decimals = 1;
    });
    expect(errorsOf(config)).toEqual([
      error('age.bands[1].serviceFields.days', 'invalid_value'),
      error('age.bands[1].serviceFields.months', 'invalid_value'),
      error('age.bands[1].serviceFields.years', 'invalid_value'),
      error('age.bands[2].serviceFields.days', 'invalid_value'),
    ]);
  });
});

describe('TC-R1-09-20 reports all errors, sorted, with a path', () => {
  it('TC-R1-09-20 gives 3 errors in order', () => {
    const config = s1((c) => {
      const duplicate = copyOf(fieldOf(c, 'religion'));
      delete (fieldsOf(c)[14] as JsonObject & { label: JsonObject }).label.bn;
      fieldsOf(c).push(duplicate);
      fieldOf(c, 'husband_name').showIf = { op: 'matches', field: 'gender', value: 'F' };
    });
    const result = parseRuleConfig(config);
    expect(result.ok).toBe(false);
    const errors = result.ok ? [] : result.errors;
    expect(errors).toEqual([
      error('form.fields[14].label.bn', 'missing_label'),
      error('form.fields[24].id', 'duplicate_id', { id: 'religion' }),
      error('form.fields[5].showIf.op', 'unknown_part', { value: 'matches' }),
    ]);
    for (const item of errors) {
      expect(Object.keys(item).sort()).toEqual(['code', 'params', 'path']);
    }
  });
});
