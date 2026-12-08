import { describe, expect, it } from 'vitest';
import { evaluateApplication } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import {
  C1,
  R1,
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

function run(values: unknown) {
  return evaluateApplication(S1P, values);
}

function ageOf(result: { eligibility: { rules: { ruleId: string }[] } }) {
  return result.eligibility.rules.find((rule) => rule.ruleId === 'age');
}

function firstOf(list: JsonObject[]): JsonObject {
  const first = list[0];
  if (first === undefined) {
    throw new Error('empty list');
  }
  return first;
}

/** S1 with the category codes `CAT_P` and `CAT_Q` only. */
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
    const ur = listOf(age, 'bands').find((b) => b.id === 'ur');
    if (ur === undefined) {
      throw new Error('no band ur');
    }
    ur.when = { op: 'eq', field: 'category', value: 'CAT_P' };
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

describe('TC-R1-09-41 gives each rule with the candidate own value', () => {
  it('gives the eligibility of R1 and no domicile_category rule', () => {
    const result = run(C1);
    expect(result.eligibility).toEqual(R1.eligibility);
    expect(result.eligibility.rules.map((rule) => rule.ruleId)).not.toContain('domicile_category');
  });
});

describe('TC-R1-09-42 checks all rules, not only up to the first failure', () => {
  it('lists the 3 rules and gives not_eligible', () => {
    const result = run(c1({ domicile_state: 'OT', category: 'SC' }));
    expect(result.eligibility.overall).toBe('not_eligible');
    expect(result.eligibility.rules).toEqual([
      {
        ruleId: 'age',
        bandId: 'scst',
        outcome: 'meets',
        value: '2000-06-15',
        limits: { bornOnOrAfter: '1989-01-01', bornOnOrBefore: '2006-01-01' },
      },
      {
        ruleId: 'domicile_category',
        outcome: 'does_not_meet',
        value: 'SC',
        limits: { values: ['UR'] },
      },
      { ruleId: 'min_percent', outcome: 'meets', value: 62.5, limits: { min: 35 } },
    ]);
  });
});

describe('TC-R1-09-43 compares the marks with the limit', () => {
  it('meets at 35', () => {
    const result = run(c1({ class_x_percent: 35 }));
    expect(result.eligibility.rules).toContainEqual({
      ruleId: 'min_percent',
      outcome: 'meets',
      value: 35,
      limits: { min: 35 },
    });
  });

  it('does not meet at 34.99', () => {
    const result = run(c1({ class_x_percent: 34.99 }));
    expect(result.eligibility.rules).toContainEqual({
      ruleId: 'min_percent',
      outcome: 'does_not_meet',
      value: 34.99,
      limits: { min: 35 },
    });
    expect(result.eligibility.overall).toBe('not_eligible');
  });
});

describe('TC-R1-09-44 has a third outcome for a missing value', () => {
  it('(a) gives unknown for a missing birth date', () => {
    const result = run(c1({}, ['birth_date']));
    expect(ageOf(result)).toEqual({
      ruleId: 'age',
      bandId: 'ur',
      outcome: 'unknown',
      value: null,
      limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' },
    });
    expect(result.eligibility.overall).toBe('unknown');
    expect(result.fieldErrors).toContainEqual({
      path: 'values.birth_date',
      code: 'required',
      params: {},
    });
  });

  it('(b) gives unknown and no band for a missing category', () => {
    const result = run(c1({}, ['category']));
    expect(ageOf(result)).toEqual({
      ruleId: 'age',
      bandId: null,
      outcome: 'unknown',
      value: '2000-06-15',
      limits: null,
    });
    expect(result.eligibility.overall).toBe('unknown');
  });

  it('(c) puts a rule that does not meet before unknown', () => {
    const result = run(c1({ class_x_percent: 20 }, ['birth_date']));
    expect(result.eligibility.overall).toBe('not_eligible');
  });
});

describe('TC-R1-09-25 (band) takes the band from the configuration', () => {
  it('gives the band ur for (S4, CAT_P)', () => {
    const result = evaluateApplication(parsed(s4()), c1({ category: 'CAT_P' }));
    expect(ageOf(result)).toMatchObject({ bandId: 'ur' });
  });
});

describe('TC-R1-09-32 (eligibility) gives unknown for values of the wrong type', () => {
  it.each([null, [], 'C1'])('gives unknown for %j', (values) => {
    expect(run(values).eligibility.overall).toBe('unknown');
  });
});

describe('the limits of an eligibility rule come from its check', () => {
  it('gives the limits for each operator', () => {
    const checks: [string, JsonObject, Record<string, unknown>][] = [
      ['r_eq', { op: 'eq', field: 'n', value: 5 }, { equals: 5 }],
      ['r_ne', { op: 'ne', field: 'n', value: 6 }, { notEquals: 6 }],
      ['r_in', { op: 'in', field: 'p', values: ['A', 'B'] }, { values: ['A', 'B'] }],
      ['r_not_in', { op: 'not_in', field: 'p', values: ['B'] }, { notValues: ['B'] }],
      ['r_gt', { op: 'gt', field: 'n', value: 4 }, { moreThan: 4 }],
      ['r_gte', { op: 'gte', field: 'n', value: 5 }, { min: 5 }],
      ['r_lt', { op: 'lt', field: 'n', value: 9 }, { lessThan: 9 }],
      ['r_lte', { op: 'lte', field: 'n', value: 5 }, { max: 5 }],
      ['r_true', { op: 'is_true', field: 'y' }, { equals: true }],
    ];
    const config = parsed(
      smallConfig(
        [
          fieldConfig('n', 'main', 'number', localText('N', 'এন'), true, {
            min: 0,
            max: 10,
            decimals: 0,
          }),
          fieldConfig('p', 'main', 'pick_list', localText('P', 'পি'), true, {
            options: [optionOf('A', 'A', 'এ'), optionOf('B', 'B', 'বি')],
          }),
          fieldConfig('y', 'main', 'yes_no', localText('Y', 'ওয়াই'), true),
        ],
        {
          eligibility: {
            rules: checks.map(([id, check]) => ({ id, kind: 'condition', check })),
          },
        },
      ),
    );
    const result = evaluateApplication(config, { n: 5, p: 'A', y: true });
    expect(result.eligibility.rules.map((r) => [r.ruleId, r.limits])).toEqual(
      checks.map(([id, , limits]) => [id, limits]),
    );
    expect(result.eligibility.rules.map((r) => r.outcome)).toEqual([
      'meets',
      'meets',
      'meets',
      'meets',
      'meets',
      'meets',
      'meets',
      'meets',
      'meets',
    ]);
  });
});

describe('rules with a when that is not true, and a check on a hidden field', () => {
  const config = parsed(
    smallConfig(
      [
        fieldConfig('p', 'main', 'pick_list', localText('P', 'পি'), false, {
          options: [optionOf('A', 'A', 'এ'), optionOf('B', 'B', 'বি')],
        }),
        fieldConfig('y', 'main', 'yes_no', localText('Y', 'ওয়াই'), false),
        fieldConfig('n', 'main', 'number', localText('N', 'এন'), false, {
          min: 0,
          max: 10,
          decimals: 0,
          showIf: { op: 'is_true', field: 'y' },
        }),
      ],
      {
        eligibility: {
          rules: [
            {
              id: 'r_when',
              kind: 'condition',
              when: { op: 'eq', field: 'p', value: 'A' },
              check: { op: 'gte', field: 'n', value: 1 },
            },
          ],
        },
      },
    ),
  );

  it('leaves out a rule whose when is false', () => {
    const result = evaluateApplication(config, { p: 'B', y: true, n: 5 });
    expect(result.eligibility).toEqual({ overall: 'eligible', rules: [] });
  });

  it('gives unknown for a rule whose when is unknown', () => {
    const result = evaluateApplication(config, { y: true, n: 5 });
    expect(result.eligibility.rules).toEqual([
      { ruleId: 'r_when', outcome: 'unknown', value: 5, limits: { min: 1 } },
    ]);
    expect(result.eligibility.overall).toBe('unknown');
  });

  it('gives unknown and no value when the check field is hidden', () => {
    const result = evaluateApplication(config, { p: 'A', y: false, n: 5 });
    expect(result.eligibility.rules).toEqual([
      { ruleId: 'r_when', outcome: 'unknown', value: null, limits: { min: 1 } },
    ]);
  });
});
