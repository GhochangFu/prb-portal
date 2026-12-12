// The limits of a document in the rule configuration (R1-15): `contentTypes`, `minKb`, `maxKb`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRuleConfig } from '../src/index.js';

type Doc = Record<string, unknown>;

const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg'];

/** The rules of `t_docs_2024`: the rules of `wbp_cons_2024` with 4 documents (`exsm_cert` last). */
function docsRules(change: (exsm: Doc) => void = () => undefined): Record<string, unknown> {
  const file = new URL('../../../drives/wbp_cons_2024/v1.json', import.meta.url);
  const rules = (JSON.parse(readFileSync(file, 'utf8')) as { rules: Record<string, unknown> })
    .rules;
  const exsm: Doc = {
    id: 'exsm_cert',
    label: {
      en: 'Ex-serviceman discharge certificate',
      bn: 'প্রাক্তন সেনাকর্মীর ডিসচার্জ শংসাপত্র',
    },
    requiredIf: { op: 'eq', field: 'service_group', value: 'E' },
    contentTypes: ['application/pdf', 'image/jpeg'],
    minKb: 50,
    maxKb: 500,
  };
  change(exsm);
  rules.documents = [
    {
      id: 'madhyamik_admit',
      label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
    },
    {
      id: 'caste_cert',
      label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
      requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
    },
    {
      id: 'msp_cert',
      label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
      requiredIf: { op: 'is_true', field: 'msp' },
    },
    exsm,
  ];
  return rules;
}

/** The errors of the rules, or `null` when they are ok. */
function errorsOf(change: (exsm: Doc) => void): { path: string; code: string; params: unknown }[] {
  const result = parseRuleConfig(docsRules(change));
  return result.ok ? [] : result.errors;
}

function only(change: (exsm: Doc) => void, path: string, code: string, params = {}): void {
  expect(errorsOf(change)).toEqual([{ path, code, params }]);
}

describe('limits of a document', () => {
  it('TC-R1-15-04 (rules) accepts the 3 keys', () => {
    const result = parseRuleConfig(docsRules());
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const [first, second, third, fourth] = result.config.documents;
    expect(fourth?.contentTypes).toEqual(['application/pdf', 'image/jpeg']);
    expect(fourth?.minKb).toBe(50);
    expect(fourth?.maxKb).toBe(500);
    for (const document of [first, second, third]) {
      expect(document).not.toHaveProperty('contentTypes');
      expect(document).not.toHaveProperty('minKb');
      expect(document).not.toHaveProperty('maxKb');
    }
  });

  it('TC-R1-15-04 (rules) refuses a bad document limit', () => {
    only(
      (d) => {
        d.contentTypes = ['image/png'];
      },
      'documents[3].contentTypes[0]',
      'not_in_list',
      { allowed: DOCUMENT_TYPES },
    );
    only(
      (d) => {
        d.contentTypes = ['application/pdf', 'application/pdf'];
      },
      'documents[3].contentTypes[1]',
      'duplicate',
    );
    only(
      (d) => {
        d.maxPages = 3;
      },
      'documents[3].maxPages',
      'unknown_key',
    );
    only(
      (d) => {
        d.id = 'Exsm-Cert';
      },
      'documents[3].id',
      'invalid_value',
    );
    const reference = errorsOf((d) => {
      d.requiredIf = { op: 'eq', field: 'zz_unknown', value: 'E' };
    });
    expect(reference).toHaveLength(1);
    expect(reference[0]?.path).toMatch(/^documents\[3\]\.requiredIf/);
    only(
      (d) => {
        d.contentTypes = [];
      },
      'documents[3].contentTypes',
      'below_min',
      { min: 1 },
    );
    only(
      (d) => {
        d.minKb = 0;
      },
      'documents[3].minKb',
      'below_min',
      { min: 1 },
    );
    only(
      (d) => {
        d.maxKb = 2049;
      },
      'documents[3].maxKb',
      'above_max',
      { max: 2048 },
    );
    only(
      (d) => {
        d.minKb = 10.5;
      },
      'documents[3].minKb',
      'invalid_value',
    );
    only(
      (d) => {
        d.minKb = '10';
      },
      'documents[3].minKb',
      'invalid_value',
    );
    only(
      (d) => {
        d.contentTypes = 'application/pdf';
      },
      'documents[3].contentTypes',
      'invalid_value',
    );
    only(
      (d) => {
        d.minKb = 400;
        d.maxKb = 300;
      },
      'documents[3]',
      'min_above_max',
    );
  });

  it('TC-R1-15-04 (rules) accepts the edges of the limits', () => {
    for (const [min, max] of [
      [1, 1],
      [2048, 2048],
      [50, 50],
    ] as const) {
      const result = parseRuleConfig(
        docsRules((d) => {
          d.minKb = min;
          d.maxKb = max;
        }),
      );
      expect(result.ok).toBe(true);
    }
    // A single key is not compared in this package (the loader of drives does it).
    expect(
      parseRuleConfig(
        docsRules((d) => {
          delete d.maxKb;
          d.minKb = 400;
        }),
      ).ok,
    ).toBe(true);
  });
});
