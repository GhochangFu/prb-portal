import { describe, expect, it } from 'vitest';
import { evaluateApplication } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import {
  C1,
  R1,
  bandOf,
  c1,
  fieldConfig,
  fieldOf,
  listOf,
  localText,
  objectOf,
  optionOf,
  parsed,
  s1,
  smallConfig,
} from './support/fixtures.js';

const S1P = parsed(s1());

/** Removes the fields `religion`, `criminal_case` and `criminal_case_details` from S1. */
function s2(): JsonObject {
  return s1((config) => {
    const form = objectOf(config, 'form');
    form.fields = listOf(form, 'fields').filter(
      (f) => f.id !== 'religion' && f.id !== 'criminal_case' && f.id !== 'criminal_case_details',
    );
  });
}

/** S1 with the category codes `CAT_P` and `CAT_Q`. */
function s4(): JsonObject {
  return s1((config) => {
    fieldOf(config, 'category').options = [
      optionOf('CAT_P', 'Category P', 'শ্রেণি পি'),
      optionOf('CAT_Q', 'Category Q', 'শ্রেণি কিউ'),
    ];
    fieldOf(config, 'ews').showIf = {
      op: 'all',
      of: [
        { op: 'eq', field: 'category', value: 'CAT_P' },
        { op: 'eq', field: 'domicile_state', value: 'WB' },
      ],
    };
    const age = objectOf(config, 'age');
    age.bands = listOf(age, 'bands').filter(
      (b) => b.id !== 'ur_t' && b.id !== 'obc' && b.id !== 'scst_t' && b.id !== 'scst',
    );
    bandOf(config, 'ur').when = { op: 'eq', field: 'category', value: 'CAT_P' };
    firstOf(listOf(objectOf(config, 'eligibility'), 'rules')).check = {
      op: 'in',
      field: 'category',
      values: ['CAT_P'],
    };
    firstOf(listOf(config, 'documents')).requiredIf = {
      op: 'eq',
      field: 'category',
      value: 'CAT_Q',
    };
    objectOf(config, 'fee').rows = [
      {
        id: 'FP',
        when: { op: 'eq', field: 'category', value: 'CAT_P' },
        applicationFee: 4321,
        processingCharge: 0,
        channels: { online: 0 },
      },
    ];
  });
}

function firstOf(list: JsonObject[]): JsonObject {
  const first = list[0];
  if (first === undefined) {
    throw new Error('empty list');
  }
  return first;
}

function run(values: unknown) {
  return evaluateApplication(S1P, values);
}

/** The errors of the result for the field `id`. */
function errorsFor(result: { fieldErrors: { path: string }[] }, id: string) {
  return result.fieldErrors.filter((e) => e.path === `values.${id}`);
}

function err(id: string, code: string, params: Record<string, unknown> = {}) {
  return { path: `values.${id}`, code, params };
}

describe('TC-R1-09-23 shows the fields of C1', () => {
  it('gives the 17 fields, no error and the values of C1', () => {
    const result = run(C1);
    expect(result.visibleFields).toEqual(R1.visibleFields);
    expect(result.requiredFields).toEqual(R1.requiredFields);
    expect(result.fieldErrors).toEqual([]);
    expect(result.valuesUsed).toEqual(C1);
    expect(result.configVersion).toBe('S1-v1');
  });
});

describe('TC-R1-09-24 asks only the questions that the configuration lists', () => {
  it('shows religion and criminal_case for S1', () => {
    const result = run(C1);
    expect(result.visibleFields).toContain('religion');
    expect(result.visibleFields).toContain('criminal_case');
  });

  it('shows no such question for S2 and C1b', () => {
    const c1b = c1({}, ['religion', 'criminal_case']);
    const result = evaluateApplication(parsed(s2()), c1b);
    for (const id of ['religion', 'criminal_case', 'criminal_case_details']) {
      expect(result.visibleFields).not.toContain(id);
    }
    expect(result.fieldErrors).toEqual([]);
  });

  it('gives unknown_field for the 2 values that S2 does not list', () => {
    const result = evaluateApplication(parsed(s2()), C1);
    expect(result.fieldErrors).toEqual([
      err('criminal_case', 'unknown_field'),
      err('religion', 'unknown_field'),
    ]);
  });
});

describe('TC-R1-09-25 (form) takes the codes from the configuration', () => {
  const config = parsed(s4());

  it('accepts CAT_P', () => {
    expect(evaluateApplication(config, c1({ category: 'CAT_P' })).fieldErrors).toEqual([]);
  });

  it('refuses UR and does not use it', () => {
    const result = evaluateApplication(config, c1({ category: 'UR' }));
    expect(result.fieldErrors).toEqual([err('category', 'not_in_list')]);
    expect(Object.keys(result.valuesUsed)).not.toContain('category');
    expect(Object.keys(result.valuesUsed)).not.toContain('ews');
  });
});

describe('TC-R1-09-27 shows the husband name only for a married female', () => {
  it.each([
    ['F', 'M', true],
    ['F', 'U', false],
    ['M', 'M', false],
    ['T', 'M', false],
  ])('gender %s and marital status %s', (gender, status, shown) => {
    const changes: Record<string, unknown> = { gender, marital_status: status };
    if (shown) {
      changes.husband_name = 'Karim Sheikh';
    }
    const result = run(c1(changes));
    expect(result.visibleFields.includes('husband_name')).toBe(shown);
    expect(result.requiredFields.includes('husband_name')).toBe(shown);
    expect(result.fieldErrors).toEqual([]);
  });
});

describe('TC-R1-09-28 does not require a hidden field', () => {
  it('(a) category SC: no ews', () => {
    const result = run(c1({ category: 'SC' }, ['ews']));
    expect(errorsFor(result, 'ews')).toEqual([]);
    expect(result.requiredFields).not.toContain('ews');
  });

  it('(b) UR and WB: ews is required', () => {
    const result = run(c1({}, ['ews']));
    expect(result.fieldErrors).toEqual([err('ews', 'required')]);
  });

  it('(c) domicile OT: no ews', () => {
    const result = run(c1({ domicile_state: 'OT' }, ['ews']));
    expect(errorsFor(result, 'ews')).toEqual([]);
    expect(result.requiredFields).not.toContain('ews');
  });
});

describe('TC-R1-09-29 does not use the value of a hidden field', () => {
  const old = c1({
    category: 'SC',
    ews: true,
    criminal_case: false,
    criminal_case_details: 'Case 12/2019',
    sub_category: 'N',
    service_years: 5,
  });
  const clean = c1({ category: 'SC' }, ['ews']);

  it('gives equal results', () => {
    expect(run(old)).toEqual(run(clean));
  });

  it('uses none of the hidden values', () => {
    const result = run(old);
    for (const id of ['ews', 'criminal_case_details', 'service_years']) {
      expect(Object.keys(result.valuesUsed)).not.toContain(id);
    }
    expect(result.requiredDocuments).toEqual(['caste_cert']);
    expect(result.fieldErrors).toEqual([]);
  });
});

describe('TC-R1-09-30 hides a field whose condition uses a hidden field', () => {
  it.each([true, false])('with a.required %s', (required) => {
    const label = localText('Label', 'লেবেল');
    const config = parsed(
      smallConfig(
        [
          fieldConfig('a', 'main', 'yes_no', label, required),
          fieldConfig('b', 'main', 'pick_list', label, false, {
            options: [optionOf('x', 'X', 'এক্স'), optionOf('y', 'Y', 'ওয়াই')],
            showIf: { op: 'is_true', field: 'a' },
          }),
          fieldConfig('c', 'main', 'text', label, true, {
            maxLength: 10,
            showIf: { op: 'eq', field: 'b', value: 'x' },
          }),
        ],
        {
          documents: [
            {
              id: 'd1',
              label: localText('Doc', 'নথি'),
              requiredIf: { op: 'eq', field: 'b', value: 'x' },
            },
          ],
        },
      ),
    );
    const result = evaluateApplication(config, { a: false, b: 'x' });
    expect(result.visibleFields).toEqual(['a']);
    expect(result.requiredFields).toEqual(required ? ['a'] : []);
    expect(result.fieldErrors).toEqual([]);
    expect(result.requiredDocuments).toEqual([]);
  });
});

describe('TC-R1-09-31 knows a missing value from false and 0', () => {
  it.each([
    ['an empty text', ''],
    ['spaces', '   '],
    ['null', null],
  ])('full_name is %s', (_name, value) => {
    expect(run(c1({ full_name: value })).fieldErrors).toEqual([err('full_name', 'required')]);
  });

  it('full_name is absent', () => {
    expect(run(c1({}, ['full_name'])).fieldErrors).toEqual([err('full_name', 'required')]);
  });

  it('false is a value', () => {
    expect(run(c1({ criminal_case: false })).fieldErrors).toEqual([]);
  });

  it('0 is a value', () => {
    const result = run(
      c1({ sub_category: 'H', service_years: 10, service_months: 0, service_days: 0 }),
    );
    expect(result.fieldErrors).toEqual([]);
    expect(result.valuesUsed.service_months).toBe(0);
  });
});

describe('TC-R1-09-32 (form) refuses a value of the wrong type', () => {
  it.each([
    ['birth_date', 20000615, 'wrong_type'],
    ['birth_date', '15/06/2000', 'wrong_type'],
    ['birth_date', '2000-02-30', 'invalid_date'],
    ['class_x_year', '2016', 'wrong_type'],
    ['criminal_case', 'Y', 'wrong_type'],
    ['category', 1, 'wrong_type'],
    ['gender', ['M'], 'wrong_type'],
    ['full_name', {}, 'wrong_type'],
  ])('%s %j gives %s', (id, value, code) => {
    expect(run(c1({ [id]: value })).fieldErrors).toEqual([err(id, code)]);
  });

  it.each([[null], [[]], ['C1']])('the whole values %j', (values) => {
    const result = run(values);
    expect(result.fieldErrors).toEqual([{ path: 'values', code: 'wrong_type', params: {} }]);
    expect(result.valuesUsed).toEqual({});
  });
});

describe('TC-R1-09-33 checks the range and the decimals of a number', () => {
  it.each([
    ['class_x_percent', 0, null],
    ['class_x_percent', 100, null],
    ['class_x_percent', 62.55, null],
    ['class_x_year', 1950, null],
    ['class_x_year', 2030, null],
    ['class_x_percent', 100.01, ['above_max', { max: 100 }]],
    ['class_x_year', 2031, ['above_max', { max: 2030 }]],
    ['class_x_percent', -0.01, ['below_min', { min: 0 }]],
    ['class_x_year', 1949, ['below_min', { min: 1950 }]],
    ['class_x_percent', 62.555, ['too_many_decimals', { decimals: 2 }]],
    ['class_x_year', 2016.5, ['too_many_decimals', { decimals: 0 }]],
  ] as const)('%s %j', (id, value, expected) => {
    const result = run(c1({ [id]: value }));
    expect(errorsFor(result, id)).toEqual(
      expected === null ? [] : [{ path: `values.${id}`, code: expected[0], params: expected[1] }],
    );
  });
});

describe('TC-R1-09-34 counts the length of a name after NFC and changes no text', () => {
  it('45 letters are right, 46 are too long', () => {
    expect(errorsFor(run(c1({ full_name: 'a'.repeat(45) })), 'full_name')).toEqual([]);
    expect(errorsFor(run(c1({ full_name: 'a'.repeat(46) })), 'full_name')).toEqual([
      err('full_name', 'too_long', { max: 45 }),
    ]);
  });

  it('keeps a Bengali name as given', () => {
    const name = 'শেখ রহমান';
    const result = run(c1({ name_bn: name }));
    expect(errorsFor(result, 'name_bn')).toEqual([]);
    expect(result.valuesUsed.name_bn).toBe(name);
  });

  it.each([
    ['one code point', 'ন\u09BF\u09DF\u09CB\u0997'],
    ['two code points', 'ন\u09BF\u09AF\u09BC\u09CB\u0997'],
  ])('accepts the word with %s as given', (_name, word) => {
    const result = run(c1({ name_bn: word }));
    expect(errorsFor(result, 'name_bn')).toEqual([]);
    expect(result.valuesUsed.name_bn).toBe(word);
  });

  it.each([
    ['one code point', 'ন\u09BF\u09DF\u09CB\u0997'],
    ['two code points', 'ন\u09BF\u09AF\u09BC\u09CB\u0997'],
  ])('TC-R1-09-34 gives the same length result for the word with %s', (_name, word) => {
    // Both words have 6 code points after NFC. 39 more letters give 45 (right), 40 give 46.
    expect(errorsFor(run(c1({ name_bn: `${word}${'ক'.repeat(39)}` })), 'name_bn')).toEqual([]);
    expect(errorsFor(run(c1({ name_bn: `${word}${'ক'.repeat(40)}` })), 'name_bn')).toEqual([
      err('name_bn', 'too_long', { max: 45 }),
    ]);
  });

  it('counts code points after NFC', () => {
    expect(errorsFor(run(c1({ name_bn: 'ক'.repeat(45) })), 'name_bn')).toEqual([]);
    expect(errorsFor(run(c1({ name_bn: 'ক'.repeat(46) })), 'name_bn')).toEqual([
      err('name_bn', 'too_long', { max: 45 }),
    ]);
    expect(errorsFor(run(c1({ name_bn: '\u09C7\u09BE'.repeat(45) })), 'name_bn')).toEqual([]);
  });

  it('refuses Bengali letters in an English name', () => {
    expect(errorsFor(run(c1({ full_name: 'শেখ রহমান' })), 'full_name')).toEqual([
      err('full_name', 'format'),
    ]);
  });
});

describe('TC-R1-09-35 does not guess a spelling or a code', () => {
  it('TC-R1-09-35 refuses a K that is U+212A (KELVIN SIGN) in an English name', () => {
    const result = run(c1({ full_name: '\u212Aumar' }));
    expect(errorsFor(result, 'full_name')).toEqual([err('full_name', 'format')]);
  });

  it('keeps "Shaikh Rahman" as given', () => {
    const result = run(c1({ full_name: 'Shaikh Rahman' }));
    expect(errorsFor(result, 'full_name')).toEqual([]);
    expect(result.valuesUsed.full_name).toBe('Shaikh Rahman');
  });

  it.each(['Sk. Rahaman', ' Shaikh Rahman', 'Shaikh  Rahman'])('refuses %j', (name) => {
    expect(errorsFor(run(c1({ full_name: name })), 'full_name')).toEqual([
      err('full_name', 'format'),
    ]);
  });

  it.each(['ur', 'UR ', 'Ur', 'U R'])('refuses the category %j', (code) => {
    expect(errorsFor(run(c1({ category: code })), 'category')).toEqual([
      err('category', 'not_in_list'),
    ]);
  });
});

describe('TC-R1-09-69 refuses control characters and permits Bengali joining characters', () => {
  const label = localText('Label', 'লেবেল');
  const config = parsed(
    smallConfig([
      fieldConfig('a', 'main', 'text', label, false, { maxLength: 45 }),
      fieldConfig('b', 'main', 'text', label, false, { maxLength: 45, format: 'name_bn' }),
    ]),
  );

  it.each(['x\u0000y', 'x\u001Fy', 'x\u007Fy'])('refuses the control character in %j', (a) => {
    expect(evaluateApplication(config, { a }).fieldErrors).toEqual([err('a', 'format')]);
  });

  it('accepts a text with a space', () => {
    expect(evaluateApplication(config, { a: 'Line one' }).fieldErrors).toEqual([]);
  });

  it('accepts a joining character inside a word', () => {
    const b = 'র\u200D্যাব';
    const result = evaluateApplication(config, { b });
    expect(result.fieldErrors).toEqual([]);
    expect(result.valuesUsed.b).toBe(b);
  });

  it.each(['\u200Cরহমান', 'রহমান\u200D'])('refuses a joining character at the edge of %j', (b) => {
    expect(evaluateApplication(config, { b }).fieldErrors).toEqual([err('b', 'format')]);
  });
});

describe('TC-R1-09-36 has safe formats', () => {
  it.each(['6000000000', '9999999999'])('accepts the mobile number %s', (mobile) => {
    expect(errorsFor(run(c1({ mobile })), 'mobile')).toEqual([]);
  });

  it.each(['5999999999', '987654321', '98765432101', '98765 43210', '９８７６５４３２１０'])(
    'refuses the mobile number %s',
    (mobile) => {
      expect(errorsFor(run(c1({ mobile })), 'mobile')).toEqual([err('mobile', 'format')]);
    },
  );

  it('stops a name of 100,000 characters at the length check', () => {
    const start = performance.now();
    const result = run(c1({ full_name: `${'a'.repeat(100_000)}!` }));
    expect(errorsFor(result, 'full_name')).toEqual([err('full_name', 'too_long', { max: 45 })]);
    expect(performance.now() - start).toBeLessThan(200);
  });

  describe('email', () => {
    const config = parsed(
      smallConfig([
        fieldConfig('email', 'main', 'text', localText('Email', 'ইমেল'), false, {
          maxLength: 254,
          format: 'email',
        }),
      ]),
    );

    it('stops 100,000 characters at the length check', () => {
      const start = performance.now();
      const result = evaluateApplication(config, { email: `${'a'.repeat(100_000)}@` });
      expect(result.fieldErrors).toEqual([err('email', 'too_long', { max: 254 })]);
      expect(performance.now() - start).toBeLessThan(200);
    });

    it('accepts an address', () => {
      expect(evaluateApplication(config, { email: 'kn@example.test' }).fieldErrors).toEqual([]);
    });

    it.each(['a@b', 'a b@example.test', 'a@@example.test'])('refuses %j', (email) => {
      expect(evaluateApplication(config, { email }).fieldErrors).toEqual([err('email', 'format')]);
    });
  });

  it.each([
    ['name_en', 'a ', 'a!'],
    ['name_bn', 'ক ', 'ক!'],
    ['mobile_in', 'a.', 'a!'],
    ['pin_in', 'a.', 'a!'],
    ['email', 'a.', 'a!'],
  ])('ends fast for a text that is made to cause backtracking in %s', (format, unit, tail) => {
    const config = parsed(
      smallConfig([
        fieldConfig('t', 'main', 'text', localText('T', 'টি'), false, { maxLength: 2000, format }),
      ]),
    );
    const t = `${unit.repeat(999)}${tail}`;
    expect(t).toHaveLength(2000);
    const start = performance.now();
    const result = evaluateApplication(config, { t });
    expect(performance.now() - start).toBeLessThan(200);
    expect(result.fieldErrors).toEqual([err('t', 'format')]);
  });
});

describe('TC-R1-09-37 checks the cross-field rules', () => {
  it('accepts hs_year 2018', () => {
    expect(run(c1({ hs_year: 2018 })).fieldErrors).toEqual([]);
  });

  it('refuses hs_year 2017', () => {
    expect(run(c1({ hs_year: 2017 })).fieldErrors).toEqual([
      err('hs_year', 'cross_field', { ruleId: 'hs_after_x' }),
    ]);
  });

  it('does not check the rule without hs_year', () => {
    expect(run(c1({}, ['hs_year'])).fieldErrors).toEqual([]);
  });

  it('accepts the dates of the MSP in order', () => {
    const values = c1({ msp: true, msp_from: '2020-01-01', msp_to: '2020-01-02' });
    expect(run(values).fieldErrors).toEqual([]);
  });

  it.each([
    ['equal', '2020-01-01', '2020-01-01'],
    ['reversed', '2020-01-02', '2020-01-01'],
  ])('refuses %s dates', (_name, from, to) => {
    const values = c1({ msp: true, msp_from: from, msp_to: to });
    expect(run(values).fieldErrors).toEqual([
      err('msp_to', 'cross_field', { ruleId: 'msp_order' }),
    ]);
  });

  it('does not check hidden dates', () => {
    const result = run(c1({ msp: false, msp_from: '2020-01-02', msp_to: '2020-01-01' }));
    expect(result.fieldErrors).toEqual([]);
    expect(Object.keys(result.valuesUsed)).not.toContain('msp_from');
  });
});

describe('TC-R1-09-38 uses a text only as data', () => {
  const sql = "' OR 1=1; EXEC xp_cmdshell 'dir' --";

  it('refuses the SQL text in a name', () => {
    expect(run(c1({ full_name: sql })).fieldErrors).toEqual([err('full_name', 'format')]);
  });

  it('keeps the SQL text in a free text', () => {
    const values = c1({ criminal_case: true, criminal_case_details: sql });
    const result = run(values);
    expect(result.fieldErrors).toEqual([]);
    expect(result.valuesUsed.criminal_case_details).toBe(sql);
    const other = run(c1({ criminal_case: true, criminal_case_details: 'a'.repeat(sql.length) }));
    expect(other.visibleFields).toEqual(result.visibleFields);
    expect(other.requiredFields).toEqual(result.requiredFields);
    expect(other.fieldErrors).toEqual(result.fieldErrors);
  });
});

describe('TC-R1-09-39 lists the required documents in configuration order', () => {
  it.each([
    [c1(), []],
    [c1({ ews: true }), ['ews_cert']],
    [c1({ category: 'SC' }, ['ews']), ['caste_cert']],
    [
      c1({ sub_category: 'H', service_years: 10, service_months: 0, service_days: 0 }),
      ['service_cert'],
    ],
    [
      c1(
        {
          category: 'SC',
          sub_category: 'E',
          service_years: 15,
          service_months: 0,
          service_days: 0,
        },
        ['ews'],
      ),
      ['caste_cert', 'discharge_cert'],
    ],
  ])('candidate %#', (values, documents) => {
    expect(run(values).requiredDocuments).toEqual(documents);
  });
});

describe('TC-R1-09-01 (unparsed) refuses a configuration that is not valid', () => {
  it('gives invalid_config', () => {
    const result = evaluateApplication({ form: 'x' } as never, C1);
    expect(result.fieldErrors).toEqual([{ path: 'config', code: 'invalid_config', params: {} }]);
    expect(result.configVersion).toBeNull();
    expect(result.valuesUsed).toEqual({});
  });

  it('parses a configuration that has no mark', () => {
    expect(evaluateApplication(s1() as never, C1)).toEqual(run(C1));
  });
});

describe('conditions on the values that were used', () => {
  const label = localText('Label', 'লেবেল');
  const doc = (id: string, requiredIf: JsonObject): JsonObject => ({
    id,
    label: localText('Doc', 'নথি'),
    requiredIf,
  });
  const config = parsed(
    smallConfig(
      [
        fieldConfig('n', 'main', 'number', label, false, { min: 0, max: 100, decimals: 1 }),
        fieldConfig('d', 'main', 'date', label, false),
        fieldConfig('p', 'main', 'pick_list', label, false, {
          options: [optionOf('x', 'X', 'এক্স'), optionOf('y', 'Y', 'ওয়াই')],
        }),
        fieldConfig('y', 'main', 'yes_no', label, false),
      ],
      {
        documents: [
          doc('gt', { op: 'gt', field: 'n', value: 5 }),
          doc('gte', { op: 'gte', field: 'n', value: 10 }),
          doc('lt', { op: 'lt', field: 'n', value: 10 }),
          doc('lte', { op: 'lte', field: 'n', value: 9 }),
          doc('ne', { op: 'ne', field: 'p', value: 'y' }),
          doc('not_in', { op: 'not_in', field: 'p', values: ['y'] }),
          doc('after', { op: 'gt', field: 'd', value: '2020-01-01' }),
          doc('set_y', { op: 'is_set', field: 'y' }),
          doc('any', {
            op: 'any',
            of: [
              { op: 'is_true', field: 'y' },
              { op: 'eq', field: 'p', value: 'x' },
            ],
          }),
          doc('not', { op: 'not', of: { op: 'is_true', field: 'y' } }),
        ],
      },
    ),
  );

  it('gives true and false', () => {
    const result = evaluateApplication(config, { n: 9.5, d: '2021-01-01', p: 'x', y: false });
    expect(result.requiredDocuments).toEqual([
      'gt',
      'lt',
      'ne',
      'not_in',
      'after',
      'set_y',
      'any',
      'not',
    ]);
  });

  it('gives false for the other side', () => {
    const result = evaluateApplication(config, { n: 10, d: '2019-01-01', p: 'y', y: true });
    expect(result.requiredDocuments).toEqual(['gt', 'gte', 'set_y', 'any']);
  });

  it('gives unknown without a value, and is_set false', () => {
    expect(evaluateApplication(config, {}).requiredDocuments).toEqual([]);
  });

  it('gives false for a not that is false and an any with 2 false', () => {
    const result = evaluateApplication(config, { n: 3, y: true, p: 'y' });
    expect(result.requiredDocuments).toEqual(['lt', 'lte', 'set_y', 'any']);
  });
});

describe('the values object', () => {
  it('refuses more than 1,000 keys with 1 error', () => {
    const values: Record<string, unknown> = {};
    for (let index = 0; index < 1001; index += 1) {
      values[`k${String(index)}`] = 1;
    }
    expect(run(values).fieldErrors).toEqual([{ path: 'values', code: 'too_large', params: {} }]);
  });

  it('reads an object without a prototype', () => {
    expect(run(Object.assign(Object.create(null) as object, C1)).fieldErrors).toEqual([]);
  });

  it('refuses an object with another prototype', () => {
    expect(run(new Map()).fieldErrors).toEqual([
      { path: 'values', code: 'wrong_type', params: {} },
    ]);
  });

  it('refuses a getter without calling it', () => {
    let calls = 0;
    const values = { ...C1 };
    Object.defineProperty(values, 'full_name', {
      enumerable: true,
      get() {
        calls += 1;
        return 'Rahim Sheikh';
      },
    });
    expect(run(values).fieldErrors).toEqual([err('full_name', 'wrong_type')]);
    expect(calls).toBe(0);
  });

  it('gives 1 error for the keys that are longer than 64 units', () => {
    const values = { ...C1, [`k${'x'.repeat(80)}`]: 1, [`j${'x'.repeat(80)}`]: 2 };
    expect(run(values).fieldErrors).toEqual([
      { path: 'values', code: 'unknown_field', params: {} },
    ]);
  });

  it('treats the own key __proto__ as data', () => {
    const values = JSON.parse(`{"__proto__": 1, "full_name": "Rahim Sheikh"}`) as unknown;
    expect(run(values).fieldErrors.map((e) => e.path)).toEqual(
      expect.arrayContaining(['values.__proto__']),
    );
  });

  it('gives too_many_decimals for a number in exponent form', () => {
    expect(errorsFor(run(c1({ class_x_percent: 1e-7 })), 'class_x_percent')).toEqual([
      err('class_x_percent', 'too_many_decimals', { decimals: 2 }),
    ]);
  });

  it('refuses a number that is not finite', () => {
    expect(errorsFor(run(c1({ class_x_percent: Number.NaN })), 'class_x_percent')).toEqual([
      err('class_x_percent', 'wrong_type'),
    ]);
  });

  it('does not throw for a proxy that throws', () => {
    const values = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('no');
        },
      },
    );
    expect(() => run(values)).not.toThrow();
    expect(run(values).fieldErrors).toEqual([
      { path: 'config', code: 'invalid_config', params: {} },
    ]);
  });

  it('keeps the fields with no condition when values is not an object', () => {
    const result = run(null);
    expect(result.visibleFields).toContain('full_name');
    expect(result.fieldErrors).toHaveLength(1);
  });
});
