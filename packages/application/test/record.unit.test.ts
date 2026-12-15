import type { CandidateFee } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { effectiveValues } from '../src/merge.js';
import { applicationColumnsOf, formValuesOf } from '../src/record.js';
import type { DraftValues } from '../src/types.js';
import type { LoadedDrive } from './support/drives.js';
import { EDU_W, profileOf, repoDrive, svcH } from './support/drives.js';

const P1 = profileOf();
const CONS = repoDrive('wbp_cons_2024');
const SI = repoDrive('wbp_si_2024');
const CONS_VALUES = { ...P1.values, ...svcH(3, 0, 0), ...EDU_W };
const SI_VALUES = {
  ...P1.values,
  departmental: false,
  post_option: 'UB',
  paper_language: 'BN',
  class_x_year: 2011,
  hs_year: 2013,
  graduation_year: 2016,
};

function effectiveOf(drive: LoadedDrive, values: Record<string, unknown>) {
  const { effective, result } = effectiveValues(drive.rules, values, P1);
  return { effective: effective as DraftValues, fee: result.fee };
}

describe('applicationColumnsOf', () => {
  it('R1-16 P6 the typed columns of wbp_cons_2024', () => {
    const { effective, fee } = effectiveOf(CONS, CONS_VALUES);
    const columns = applicationColumnsOf(CONS.rules, effective, fee);
    expect(columns).toMatchObject({
      dob: '1995-06-15',
      gender: 'M',
      caste: 'G',
      domicileState: '36',
      post: null,
      isExServiceman: false,
      isCivicVolunteer: false,
      isHomeGuard: true,
      isMsp: false,
    });
    expect(columns.fee).toMatch(/^\d+\.\d{2}$/);
    expect(columns.fee).toBe('170.00');
    expect(columns.extraFields.service_years).toBe(3);
    expect(columns.extraFields.service_group).toBe('H');
    expect(columns.extraFields.msp).toBe(false);
    for (const key of ['gender', 'category', 'birth_date', 'domicile_state']) {
      expect(columns.extraFields, key).not.toHaveProperty(key);
    }
    // The field order of the form.
    const order = CONS.rules.form.fields.map((field) => field.id);
    const keys = Object.keys(columns.extraFields);
    expect(keys).toEqual(order.filter((id) => keys.includes(id)));
  });

  it('R1-16 P6 the flags of the service group and of the claim field', () => {
    const flags = (values: Record<string, unknown>) => {
      const { effective, fee } = effectiveOf(CONS, { ...CONS_VALUES, ...values });
      const columns = applicationColumnsOf(CONS.rules, effective, fee);
      return [columns.isExServiceman, columns.isHomeGuard, columns.isCivicVolunteer, columns.isMsp];
    };
    expect(flags({ service_group: 'E' })).toEqual([true, false, false, false]);
    expect(flags({ service_group: 'C' })).toEqual([false, false, true, false]);
    expect(flags({ service_group: 'V' })).toEqual([false, false, false, false]);
    expect(
      flags({ msp: true, msp_from: '2015-01-01', msp_to: '2018-01-01', service_group: 'N' }),
    ).toEqual([false, false, false, true]);
  });

  it('R1-16 P6 the post column of wbp_si_2024', () => {
    const { effective, fee } = effectiveOf(SI, SI_VALUES);
    const columns = applicationColumnsOf(SI.rules, effective, fee);
    expect(columns.post).toBe('UB');
    expect(columns.extraFields).not.toHaveProperty('post_option');
    expect(columns.extraFields.paper_language).toBe('BN');
    expect(columns.isHomeGuard).toBe(false);
  });

  it('R1-16 P6 the round trip', () => {
    for (const [drive, values] of [
      [CONS, CONS_VALUES],
      [SI, SI_VALUES],
    ] as const) {
      const { effective, fee } = effectiveOf(drive, values);
      const back = formValuesOf(drive.rules, applicationColumnsOf(drive.rules, effective, fee));
      expect(back).toStrictEqual(effective);
      expect(Object.keys(back)).toEqual(Object.keys(effective));
    }
  });

  it('R1-16 P20 no fee row gives a null fee', () => {
    const { effective } = effectiveOf(CONS, CONS_VALUES);
    const fee: CandidateFee = { code: 'no_fee_rule', params: {} };
    expect(applicationColumnsOf(CONS.rules, effective, fee).fee).toBeNull();
    const paise: CandidateFee = { rowId: 'r1', online: 12345 };
    expect(applicationColumnsOf(CONS.rules, effective, paise).fee).toBe('123.45');
  });

  it('R1-16 P6 a column field with no text value stays in extra_fields', () => {
    const effective: DraftValues = { gender: 7, category: 'G' };
    const fee: CandidateFee = { code: 'missing_value', params: {} };
    const columns = applicationColumnsOf(CONS.rules, effective, fee);
    expect(columns.gender).toBeNull();
    expect(columns.dob).toBeNull();
    expect(columns.extraFields).toStrictEqual({ gender: 7 });
    expect(formValuesOf(CONS.rules, columns)).toStrictEqual(effective);
  });
});
