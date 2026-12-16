// R1-61 Task 6: the new fields of the `v2` files in the form check of the engine
// (`evaluateApplication` of `@prb/rules` runs `evaluateForm`), with the values of a valid
// candidate of the committed `v2` set.
import { evaluateApplication } from '@prb/rules';
import type { ApplicationResult, RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import { committedCandidates } from './acceptance/committed.js';
import { driveBytes, drivePath } from './support/files.js';

type Values = Record<string, string | number | boolean>;

const X30 = 'A'.repeat(30);
const X31 = 'A'.repeat(31);
const R200 = 'অ'.repeat(200);
const R201 = 'অ'.repeat(201);

function rulesOf(code: string): RuleConfig {
  const result = loadDriveConfig(driveBytes(code, 'v2.json'), drivePath(code, 'v2.json'));
  if (!result.ok) {
    throw new Error(`${code}: ${JSON.stringify(result.errors)}`);
  }
  return result.rules;
}

/** The values of a valid candidate of the committed `v2` set (no field error expected). */
function validValues(code: string, id: string): Values {
  const candidate = committedCandidates(code, 2).find((entry) => entry.id === id);
  if (candidate === undefined) {
    throw new Error(`${code}: no candidate ${id}`);
  }
  expect(candidate.expected.fieldErrors).toStrictEqual([]);
  return { ...candidate.values };
}

function run(code: string, values: Values): ApplicationResult {
  return evaluateApplication(rulesOf(code), values);
}

function errors(result: ApplicationResult): [string, string, Record<string, unknown>][] {
  return result.fieldErrors.map((error) => [error.path, error.code, error.params]);
}

/** A copy of the values without the keys. */
function without(values: Values, ...keys: string[]): Values {
  const copy = { ...values };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}

describe('TC-R1-61-72 MSP fields in the form check', () => {
  const code = 'kp_cons_2024';
  const msp = (): Values => ({
    ...validValues(code, 'c32-86-a-n'),
    msp: true,
    msp_from: '2021-01-01',
    msp_to: '2024-01-01',
  });

  it('TC-R1-61-72 (a) msp Yes, no area, no discipline', () => {
    expect(errors(run(code, msp()))).toStrictEqual([
      ['values.msp_area', 'required', {}],
      ['values.msp_discipline', 'required', {}],
    ]);
  });

  it('TC-R1-61-72 (b) msp Yes, national, kabaddi', () => {
    const result = run(code, { ...msp(), msp_area: 'national', msp_discipline: 'kabaddi' });
    expect(errors(result)).toStrictEqual([]);
    expect(result.valuesUsed.msp_area).toBe('national');
    expect(result.valuesUsed.msp_discipline).toBe('kabaddi');
  });

  it('TC-R1-61-72 (c) msp No, an area', () => {
    const result = run(code, { ...validValues(code, 'c32-86-a-n'), msp_area: 'national' });
    expect(errors(result)).toStrictEqual([]);
    expect(result.visibleFields).not.toContain('msp_area');
    expect(result.valuesUsed).not.toHaveProperty('msp_area');
  });

  it.each(['chess', '2'])('TC-R1-61-72 (d), (e) msp Yes, area %s', (area) => {
    const result = run(code, { ...msp(), msp_area: area, msp_discipline: 'kabaddi' });
    expect(errors(result)).toStrictEqual([['values.msp_area', 'not_in_list', {}]]);
  });
});

describe('TC-R1-61-73 NCO registration in the form check', () => {
  const code = 'kp_cons_2024';
  const nco = (): Values => ({ ...validValues(code, 'c32-86-a-n'), nco: true });

  it('TC-R1-61-73 X30 has no error', () => {
    const result = run(code, { ...nco(), nco_registration_no: X30 });
    expect(errors(result)).toStrictEqual([]);
    expect(result.valuesUsed.nco_registration_no).toBe(X30);
  });

  it('TC-R1-61-73 X31 is too long', () => {
    expect(errors(run(code, { ...nco(), nco_registration_no: X31 }))).toStrictEqual([
      ['values.nco_registration_no', 'too_long', { max: 30 }],
    ]);
  });

  it('TC-R1-61-73 a missing number is required', () => {
    expect(errors(run(code, nco()))).toStrictEqual([
      ['values.nco_registration_no', 'required', {}],
    ]);
  });

  it('TC-R1-61-73 nco No: no error, the value is not used', () => {
    const result = run(code, {
      ...validValues(code, 'c32-86-a-n'),
      nco: false,
      nco_registration_no: X30,
    });
    expect(errors(result)).toStrictEqual([]);
    expect(result.valuesUsed).not.toHaveProperty('nco_registration_no');
  });
});

describe('TC-R1-61-74 government and criminal fields in the form check', () => {
  const code = 'wbp_si_2024';
  const base = (): Values => validValues(code, 'c33-86-c-m');

  it('TC-R1-61-74 (a) govt_employed Yes and R200 (Bengali text)', () => {
    const result = run(code, { ...base(), govt_employed: true, govt_organisation: R200 });
    expect(errors(result)).toStrictEqual([]);
    expect(result.valuesUsed.govt_organisation).toBe(R200);
  });

  it('TC-R1-61-74 (b) R201 is too long', () => {
    expect(
      errors(run(code, { ...base(), govt_employed: true, govt_organisation: R201 })),
    ).toStrictEqual([['values.govt_organisation', 'too_long', { max: 200 }]]);
  });

  it('TC-R1-61-74 (c) govt_employed missing', () => {
    expect(errors(run(code, without(base(), 'govt_employed')))).toStrictEqual([
      ['values.govt_employed', 'required', {}],
    ]);
  });

  it('TC-R1-61-74 (d) criminal_case missing', () => {
    expect(errors(run(code, without(base(), 'criminal_case')))).toStrictEqual([
      ['values.criminal_case', 'required', {}],
    ]);
  });

  it("TC-R1-61-74 (e) criminal_case 'yes'", () => {
    expect(errors(run(code, { ...base(), criminal_case: 'yes' }))).toStrictEqual([
      ['values.criminal_case', 'wrong_type', {}],
    ]);
  });

  it('TC-R1-61-74 (f) govt_employed No and R200: no error, the text is not used', () => {
    const result = run(code, { ...base(), govt_employed: false, govt_organisation: R200 });
    expect(errors(result)).toStrictEqual([]);
    expect(result.valuesUsed).not.toHaveProperty('govt_organisation');
    expect(result.visibleFields).not.toContain('govt_organisation');
  });

  it('TC-R1-61-74 the organisation is required when govt_employed is Yes', () => {
    expect(errors(run(code, { ...base(), govt_employed: true }))).toStrictEqual([
      ['values.govt_organisation', 'required', {}],
    ]);
  });
});
