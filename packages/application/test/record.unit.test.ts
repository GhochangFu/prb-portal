import type { CandidateFee } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { effectiveValues } from '../src/merge.js';
import { applicationColumnsOf, formValuesOf } from '../src/record.js';
import type { DraftValues } from '../src/types.js';
import type { LoadedDrive } from './support/drives.js';
import { EDU_W, editedDrive, profileOf, repoDrive, rulesOf, svcH } from './support/drives.js';
import type { JsonObject } from './support/drives.js';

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

const KP = repoDrive('kp_si_2023');
const KP_VALUES = {
  ...P1.values,
  departmental: false,
  previous_attempts: 0,
  post_option: 'ALL3',
  post_pref_2: 'AB',
  paper_language: 'BN',
  class_x_year: 2011,
  hs_year: 2013,
  graduation_year: 2016,
};

// The fields of the form of a JSON copy.
function fieldsOf(config: JsonObject): JsonObject[] {
  return (rulesOf(config).form as { fields: JsonObject[] }).fields;
}

// kp_si_2023 with a third preference after the second one, shown with no condition.
const KP3 = editedDrive('kp_si_2023', (config) => {
  const fields = fieldsOf(config);
  const second = fields.findIndex((field) => field.id === 'post_pref_2');
  const third: JsonObject = {
    ...fields[second],
    id: 'post_pref_3',
    label: { en: 'Third', bn: 'তৃতীয়' },
    required: false,
  };
  delete third.showIf;
  fields.splice(second + 1, 0, third);
});

// wbp_cons_2024 with a yes/no sports claim field in the section service.
const CONS_SPORTS = editedDrive('wbp_cons_2024', (config) => {
  fieldsOf(config).push({
    id: 'sports',
    section: 'service',
    type: 'yes_no',
    label: { en: 'Sports quota', bn: 'ক্রীড়া কোটা' },
    required: false,
  });
});

// wbp_cons_2024 with the 1 list of the drives of 2026 in place of the claim fields.
const CONS_HORIZONTAL = editedDrive('wbp_cons_2024', (config) => {
  const codes = ['none', 'exsm', 'agni', 'msp', 'nco', 'hgnvf'];
  fieldsOf(config).push({
    id: 'horizontal',
    section: 'service',
    type: 'pick_list',
    label: { en: 'Horizontal category', bn: 'অনুভূমিক শ্রেণি' },
    required: true,
    options: codes.map((code) => ({ code, label: { en: code, bn: code } })),
  });
});

function effectiveOf(drive: LoadedDrive, values: Record<string, unknown>) {
  const { effective, result } = effectiveValues(drive.rules, values, P1);
  return { effective, fee: result.fee };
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

  it('TC-R1-164-02 the flags of a drive with 1 list of horizontal categories', () => {
    const drive = CONS_HORIZONTAL;
    const flags = (horizontal: string) => {
      const values: Record<string, unknown> = { ...CONS_VALUES, horizontal };
      delete values.service_group;
      const { effective, fee } = effectiveOf(drive, values);
      const columns = applicationColumnsOf(drive.rules, effective, fee);
      expect(columns.extraFields.horizontal).toBe(horizontal);
      return [columns.isExServiceman, columns.isHomeGuard, columns.isCivicVolunteer, columns.isMsp];
    };
    expect(flags('exsm')).toEqual([true, false, false, false]);
    expect(flags('hgnvf')).toEqual([false, true, false, false]);
    expect(flags('msp')).toEqual([false, false, false, true]);
    for (const code of ['none', 'agni', 'nco']) {
      expect(flags(code), code).toEqual([false, false, false, false]);
    }
  });

  it('R1-16 P6 the post column of wbp_si_2024', () => {
    const { effective, fee } = effectiveOf(SI, SI_VALUES);
    const columns = applicationColumnsOf(SI.rules, effective, fee);
    expect(columns.post).toBe('UB');
    expect(columns.extraFields).not.toHaveProperty('post_option');
    expect(columns.extraFields.paper_language).toBe('BN');
    expect(columns.isHomeGuard).toBe(false);
  });

  it('R1-16 P6 the post preferences: the post, then each preference field in order', () => {
    const of = (drive: LoadedDrive, values: Record<string, unknown>) => {
      const { effective, fee } = effectiveOf(drive, values);
      return applicationColumnsOf(drive.rules, effective, fee);
    };
    expect(of(CONS, CONS_VALUES).postPreferences).toBeNull();
    expect(of(SI, SI_VALUES).postPreferences).toEqual(['UB']);
    const kp = of(KP, KP_VALUES);
    expect(kp.post).toBe('ALL3');
    expect(kp.postPreferences).toEqual(['ALL3', 'AB']);
    expect(kp.extraFields).not.toHaveProperty('post_pref_2');
    expect(kp.extraFields).not.toHaveProperty('post_option');
    // A hidden second preference: only the post.
    const one = of(KP, { ...KP_VALUES, post_option: 'UB' });
    expect(one.postPreferences).toEqual(['UB']);
    expect(one.extraFields).not.toHaveProperty('post_pref_2');
    // 3 preferences in order; a third preference after a gap stays in extra_fields.
    expect(of(KP3, { ...KP_VALUES, post_pref_3: 'SGT' }).postPreferences).toEqual([
      'ALL3',
      'AB',
      'SGT',
    ]);
    const gap = of(KP3, { ...KP_VALUES, post_option: 'UB', post_pref_3: 'SGT' });
    expect(gap.postPreferences).toEqual(['UB']);
    expect(gap.extraFields.post_pref_3).toBe('SGT');
  });

  it('R1-16 P6 the sports flag: false with no sports claim field', () => {
    const { effective, fee } = effectiveOf(CONS, CONS_VALUES);
    expect(applicationColumnsOf(CONS.rules, effective, fee).isSports).toBe(false);
    const flag = (sports: boolean) => {
      const made = effectiveOf(CONS_SPORTS, { ...CONS_VALUES, sports });
      const columns = applicationColumnsOf(CONS_SPORTS.rules, made.effective, made.fee);
      return [columns.isSports, columns.extraFields.sports];
    };
    expect(flag(true)).toEqual([true, true]);
    expect(flag(false)).toEqual([false, false]);
  });

  it('R1-16 P6 the round trip', () => {
    for (const [drive, values] of [
      [CONS, CONS_VALUES],
      [SI, SI_VALUES],
      [KP, KP_VALUES],
      [KP, { ...KP_VALUES, post_option: 'UB' }],
      [KP3, { ...KP_VALUES, post_pref_3: 'SGT' }],
      [KP3, { ...KP_VALUES, post_option: 'UB', post_pref_3: 'SGT' }],
      [CONS_SPORTS, { ...CONS_VALUES, sports: true }],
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
