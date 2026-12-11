import { evaluateCandidate } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { effectiveValues, mergeSection } from '../src/merge.js';
import {
  EDU_W,
  NO_PROFILE,
  PROFILE_KEYS,
  SVC_N,
  profileOf,
  repoDrive,
  svcH,
  textDrive,
} from './support/drives.js';

const CONS = repoDrive('wbp_cons_2024').rules;
const CONS_ORDER = CONS.form.fields.map((field) => field.id);

/** The keys of an object in the field order of the configuration. */
function inFieldOrder(keys: readonly string[]): string[] {
  return CONS_ORDER.filter((id) => keys.includes(id));
}

describe('mergeSection', () => {
  it('TC-R1-14-51 (a) drops the value of a hidden field', () => {
    const { stored } = mergeSection(
      CONS,
      'service',
      { service_group: 'N', service_years: 5 },
      {},
      NO_PROFILE,
    );
    expect(stored).toStrictEqual({ service_group: 'N' });
  });

  it('TC-R1-14-51 (b) drops the values that a "no" answer hides', () => {
    const { stored, effective } = mergeSection(
      CONS,
      'education',
      { class_x_year: 2011, hs_passed: false, hs_year: 2013 },
      {},
      NO_PROFILE,
    );
    expect(stored).toStrictEqual({ class_x_year: 2011, hs_passed: false });
    expect(effective).toStrictEqual({ class_x_year: 2011, hs_passed: false });
  });

  it('TC-R1-14-51 (c) stores a text in NFC', () => {
    const rules = textDrive().rules;
    const { stored } = mergeSection(
      rules,
      'other',
      { identification_mark: 'A mole', name_in_bengali: 'রায়' },
      {},
      NO_PROFILE,
    );
    expect(stored.name_in_bengali).toBe('রায়');
    expect(stored.identification_mark).toBe('A mole');
  });

  it('TC-R1-14-51 (d) keeps the JSON type of a number and a boolean', () => {
    const { stored } = mergeSection(
      CONS,
      'service',
      { ...svcH(3, 0, 0), nco: true },
      {},
      profileOf(),
    );
    expect(stored.service_years).toBe(3);
    expect(typeof stored.service_years).toBe('number');
    expect(stored.nco).toBe(true);
    expect(typeof stored.nco).toBe('boolean');
  });

  it('TC-R1-14-51 (e) drops a stored key that the configuration does not have; the key order is the field order', () => {
    const storedValues = {
      hs_passed: true,
      old_field: 'x',
      graduation_year: 2016,
      class_x_year: 2011,
      hs_year: 2013,
    };
    const { stored, effective } = mergeSection(CONS, 'service', SVC_N, storedValues, profileOf());
    expect(stored).not.toHaveProperty('old_field');
    expect(effective).not.toHaveProperty('old_field');
    expect(Object.keys(stored)).toEqual(inFieldOrder(Object.keys(stored)));
    expect(Object.keys(effective)).toEqual(inFieldOrder(Object.keys(effective)));
    expect(Object.keys(stored)).toEqual([
      'service_group',
      'nco',
      'msp',
      'class_x_year',
      'hs_passed',
      'hs_year',
      'graduation_year',
    ]);
  });

  it('TC-R1-14-51 replaces the stored values of the section only', () => {
    const storedValues = { ...EDU_W, ...svcH(5, 1, 2) };
    const { stored } = mergeSection(
      CONS,
      'service',
      { service_group: 'N' },
      storedValues,
      NO_PROFILE,
    );
    expect(stored).toStrictEqual({ service_group: 'N', ...EDU_W });
  });

  it('TC-R1-14-51 ignores a null value and an undefined value', () => {
    const { stored } = mergeSection(
      CONS,
      'service',
      { service_group: 'N', nco: null, msp: undefined },
      { nco: true, msp: true },
      NO_PROFILE,
    );
    expect(stored).toStrictEqual({ service_group: 'N' });
  });

  it('TC-R1-14-51 (P1) a stored profile value of another section stays in stored; effective has the current value', () => {
    const { stored, effective } = mergeSection(
      CONS,
      'service',
      SVC_N,
      { category: 'G' },
      profileOf({ category: 'C' }),
    );
    expect(stored.category).toBe('G');
    expect(effective.category).toBe('C');
    expect(stored).not.toHaveProperty('gender');
    expect(effective).toMatchObject({ birth_date: '1995-06-15', gender: 'M', ews: false });
  });

  it('TC-R1-14-51 (P1) a save of the section stores the current profile values of the section', () => {
    const { stored, effective } = mergeSection(
      CONS,
      'personal',
      { category: 'T', gender: 'F' },
      { category: 'G' },
      profileOf({ category: 'C' }),
    );
    expect(stored).toStrictEqual({
      birth_date: '1995-06-15',
      gender: 'M',
      category: 'C',
      domicile_state: '36',
      ews: false,
    });
    expect(effective).toStrictEqual(stored);
  });

  it('TC-R1-14-51 removes a stored value of another section that the profile now hides', () => {
    const { stored } = mergeSection(
      CONS,
      'service',
      SVC_N,
      { tg_declaration: true },
      profileOf({ gender: 'M' }),
    );
    expect(stored).not.toHaveProperty('tg_declaration');
  });

  it('TC-R1-14-51 does not call a getter and does not change the inputs', () => {
    let calls = 0;
    const sectionValues = { service_group: 'N' };
    Object.defineProperty(sectionValues, 'nco', {
      enumerable: true,
      get: () => {
        calls += 1;
        return true;
      },
    });
    const storedValues = { nco: false };
    const { stored } = mergeSection(CONS, 'service', sectionValues, storedValues, NO_PROFILE);
    expect(calls).toBe(0);
    expect(stored).toStrictEqual({ service_group: 'N' });
    expect(storedValues).toStrictEqual({ nco: false });
  });
});

describe('effectiveValues', () => {
  it('TC-R1-14-51 puts the current profile values on top and drops unknown and hidden fields', () => {
    const { effective, result } = effectiveValues(
      CONS,
      { category: 'G', old_field: 1, service_group: 'N', service_years: 4, ...EDU_W },
      profileOf({ category: 'C' }),
    );
    expect(effective).toStrictEqual({
      birth_date: '1995-06-15',
      gender: 'M',
      category: 'C',
      domicile_state: '36',
      ews: false,
      service_group: 'N',
      ...EDU_W,
    });
    expect(result).toEqual(evaluateCandidate(CONS, 'draft', effective));
    expect(result.visibleFields).toEqual(expect.arrayContaining(PROFILE_KEYS));
  });

  it('TC-R1-14-51 keeps only text, number and boolean values', () => {
    const { effective } = effectiveValues(
      CONS,
      { service_group: ['N'], nco: { a: 1 } },
      NO_PROFILE,
    );
    expect(effective).toStrictEqual({});
  });
});
