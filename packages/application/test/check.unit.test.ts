import { evaluateCandidate } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { checkSection } from '../src/check.js';
import { editFormRulesOf } from '../src/edit-form-rules.js';
import { formRulesOf } from '../src/form-rules.js';
import { effectiveValues } from '../src/merge.js';
import type { FieldIssue, ProfileFormValues } from '../src/types.js';
import {
  EDU_W,
  SVC_N,
  deepFrozen,
  obcSplitDrive,
  profileOf,
  repoDrive,
  svcH,
} from './support/drives.js';

const CONS = repoDrive('wbp_cons_2024').rules;
const SI = repoDrive('wbp_si_2024').rules;
const P1 = profileOf();
const P6 = profileOf({ birth_date: '1991-01-01', gender: 'T' });

function issue(fieldId: string, code: string, params: FieldIssue['params'] = {}): FieldIssue {
  return { path: `values.${fieldId}`, fieldId, code, params };
}

/** The 3 bodies (a) to (c) of TC-R1-14-50. */
const CASES = [
  { name: '(a)', rules: CONS, section: 'service', body: SVC_N, profile: P1 },
  { name: '(b)', rules: CONS, section: 'personal', body: {}, profile: P6 },
  {
    name: '(c)',
    rules: SI,
    section: 'education',
    body: { class_x_year: 2010, hs_year: 2011, graduation_year: 2014 },
    profile: P1,
  },
] as const;

describe('checkSection', () => {
  it('TC-R1-14-50 (a) no error for the section, although other sections have no value', () => {
    const check = checkSection(CONS, 'service', SVC_N, {}, P1);
    expect(check.issues).toEqual([]);
    expect(check.result.fieldErrors.length).toBeGreaterThan(0);
    expect(check.stored).toStrictEqual(SVC_N);
    expect(check.result).toEqual(evaluateCandidate(CONS, 'draft', check.effective));
  });

  it('TC-R1-14-50 (b) the showIf of a field reads the profile value', () => {
    const check = checkSection(CONS, 'personal', {}, {}, P6);
    expect(check.issues).toStrictEqual([issue('tg_declaration', 'required')]);
  });

  it('TC-R1-14-50 (c) a cross-field error belongs to the section of its left field', () => {
    const check = checkSection(
      SI,
      'education',
      { class_x_year: 2010, hs_year: 2011, graduation_year: 2014 },
      {},
      P1,
    );
    expect(check.issues).toStrictEqual([issue('hs_year', 'cross_field', { ruleId: 'hs_after_x' })]);
  });

  it('TC-R1-14-50 (d) no error; the result keeps the stored values of the other sections', () => {
    const check = checkSection(CONS, 'service', svcH(3, 0, 0), EDU_W, P1);
    expect(check.issues).toEqual([]);
    expect(check.stored).toMatchObject(EDU_W);
    expect(check.stored).toMatchObject(svcH(3, 0, 0));
  });

  it('TC-R1-14-50 (e) frozen inputs: no throw, the inputs do not change', () => {
    const body = deepFrozen(svcH(3, 0, 0));
    const stored = deepFrozen({ ...EDU_W, category: 'G' });
    const profile = deepFrozen(P1);
    const check = checkSection(CONS, 'service', body, stored, profile);
    expect(check.issues).toEqual([]);
    expect(body).toStrictEqual(svcH(3, 0, 0));
    expect(stored).toStrictEqual({ ...EDU_W, category: 'G' });
    expect(profile).toStrictEqual(P1);
  });

  it('TC-R1-14-50 (f) a getter and a key __proto__: no throw, an error, no change of Object.prototype', () => {
    let calls = 0;
    const body = JSON.parse(
      '{"__proto__":{"polluted":true},"service_group":"N","nco":false}',
    ) as Record<string, unknown>;
    Object.defineProperty(body, 'msp', {
      enumerable: true,
      get: () => {
        calls += 1;
        return false;
      },
    });
    const check = checkSection(CONS, 'service', body, {}, P1);
    expect(check.issues.length).toBeGreaterThan(0);
    expect(check.issues).toStrictEqual([
      issue('msp', 'wrong_type'),
      issue('__proto__', 'unknown_field'),
    ]);
    expect(calls).toBe(0);
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(check.stored).not.toHaveProperty('msp');
  });

  it('TC-R1-14-50 a body key of a profile field gives from_profile', () => {
    const check = checkSection(CONS, 'personal', { gender: 'F' }, {}, P1);
    expect(check.issues).toStrictEqual([issue('gender', 'from_profile')]);
    expect(check.stored.gender).toBe('M');
  });

  it('TC-R1-14-50 a value that is not in allowedOptions gives not_in_list', () => {
    const rules = obcSplitDrive().rules;
    const profile: ProfileFormValues = {
      values: { birth_date: '1995-06-15', gender: 'M', domicile_state: '36', ews: false },
      fromProfile: ['birth_date', 'gender', 'domicile_state', 'ews'],
      allowedOptions: { category: ['A', 'B'] },
    };
    const refused = checkSection(rules, 'personal', { category: 'G' }, {}, profile);
    expect(refused.issues).toStrictEqual([issue('category', 'not_in_list')]);
    expect(refused.stored).not.toHaveProperty('category');
    const allowed = checkSection(rules, 'personal', { category: 'B' }, {}, profile);
    expect(allowed.issues).toEqual([]);
    expect(allowed.stored.category).toBe('B');
    const missing = checkSection(rules, 'personal', {}, {}, profile);
    expect(missing.issues).toStrictEqual([issue('category', 'required')]);
  });

  it('TC-R1-14-50 the order: known fields in field order, cross-field last, then unknown keys in body order', () => {
    const body = {
      zzz: 1,
      msp: true,
      msp_from: '2022-05-01',
      msp_to: '2022-01-01',
      class_x_year: 2011,
      service_group: 'H',
      service_years: -1,
      service_months: 12,
    };
    const check = checkSection(CONS, 'service', body, {}, P1);
    expect(check.issues).toStrictEqual([
      issue('service_years', 'below_min', { min: 0 }),
      issue('service_months', 'above_max', { max: 11 }),
      issue('service_days', 'required'),
      issue('nco', 'required'),
      issue('msp_to', 'cross_field', { ruleId: 'msp_order' }),
      issue('zzz', 'unknown_field'),
      issue('class_x_year', 'unknown_field'),
    ]);
  });

  it('TC-R1-14-50 decimals and a wrong type', () => {
    const check = checkSection(
      CONS,
      'service',
      { ...svcH(3, 0, 0), service_years: 3.5, service_days: '4' },
      {},
      P1,
    );
    expect(check.issues).toStrictEqual([
      issue('service_years', 'too_many_decimals', { decimals: 0 }),
      issue('service_days', 'wrong_type'),
    ]);
  });

  it('TC-R1-14-50 errors of other sections do not block the save of a section', () => {
    const stored = { msp: true, msp_from: '2022-05-01', msp_to: '2022-01-01', class_x_year: 1900 };
    const check = checkSection(CONS, 'personal', {}, stored, P1);
    expect(check.issues).toEqual([]);
  });

  it('TC-R1-14-50 an unknown key of more than 64 characters has no field ID', () => {
    const check = checkSection(CONS, 'service', { ...SVC_N, ['k'.repeat(65)]: 1 }, {}, P1);
    expect(check.issues).toStrictEqual([
      { path: 'values', fieldId: '', code: 'unknown_field', params: {} },
    ]);
  });

  it('TC-R1-14-50 more keys than fields of the section gives only too_large', () => {
    const body = Object.fromEntries(Array.from({ length: 9 }, (_, at) => [`k${String(at)}`, at]));
    const check = checkSection(CONS, 'service', body, {}, P1);
    expect(check.issues).toStrictEqual([
      { path: 'values', fieldId: '', code: 'too_large', params: {} },
    ]);
  });

  it.each([
    ['an array', []],
    ['a text', 'x'],
    ['null', null],
    ['a date', new Date(0)],
  ])('TC-R1-14-50 values that are %s give wrong_type', (_name, body) => {
    const check = checkSection(CONS, 'service', body, {}, P1);
    expect(check.issues).toStrictEqual([
      { path: 'values', fieldId: '', code: 'wrong_type', params: {} },
    ]);
  });

  it('TC-R1-14-50 an unknown section throws RangeError', () => {
    expect(() => checkSection(CONS, 'payment', {}, {}, P1)).toThrow(RangeError);
  });

  it.each(CASES)(
    'TC-R1-14-50 $name formRulesOf gives the same issues as the full rules',
    (entry) => {
      const full = checkSection(entry.rules, entry.section, entry.body, {}, entry.profile);
      const formOnly = checkSection(
        formRulesOf(entry.rules.form),
        entry.section,
        entry.body,
        {},
        entry.profile,
      );
      expect(formOnly.issues).toStrictEqual(full.issues);
      expect(formOnly.stored).toStrictEqual(full.stored);
    },
  );
});

describe('formRulesOf', () => {
  it('TC-R1-14-50 (P5) a configuration with the form only', () => {
    const rules = formRulesOf(CONS.form);
    expect(rules.form).toStrictEqual(CONS.form);
    expect(rules.eligibility.rules).toEqual([]);
    expect(rules.age).toBeUndefined();
    expect(rules.fee.rows).toHaveLength(1);
    expect(rules.fee.rows[0]?.applicationFee).toBe(0);
    expect(rules.documents).toEqual([]);
    expect(Object.isFrozen(rules)).toBe(true);
  });

  it('TC-R1-85-21 editFormRulesOf: with the documents of a view, the run gives the documents of the values', () => {
    const label = { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' };
    const documents = [
      { slot: 'document.admit', label, requiredIf: null },
      {
        slot: 'document.caste_cert',
        label,
        requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
      },
    ];
    const neededOf = (rules: ReturnType<typeof formRulesOf>, category: string) =>
      effectiveValues(rules, { category }, { values: {}, fromProfile: [], allowedOptions: {} })
        .result.requiredDocuments;
    const rules = editFormRulesOf(CONS.form, documents);
    expect(neededOf(rules, 'G')).toEqual(['admit']);
    expect(neededOf(rules, 'O')).toEqual(['admit', 'caste_cert']);
    // With no documents the result is as before.
    expect(neededOf(editFormRulesOf(CONS.form, []), 'O')).toEqual([]);
    expect(() =>
      editFormRulesOf(CONS.form, [{ slot: 'photo', label, requiredIf: { op: 'no_such' } }]),
    ).toThrow(RangeError);
  });

  it('TC-R1-14-50 (P5) throws RangeError for a form that the engine refuses', () => {
    expect(() => formRulesOf({ ...CONS.form, sections: [] })).toThrow(RangeError);
    expect(() => formRulesOf(null as unknown as typeof CONS.form)).toThrow(RangeError);
  });
});
