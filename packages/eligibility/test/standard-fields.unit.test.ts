import { describe, expect, it } from 'vitest';
import { STANDARD_FIELDS, postPreferenceFieldOf, serviceGroupOf } from '../src/standard-fields.js';
import { DRIVE_CODES, repoDrive } from './support/drives.js';

describe('the standard fields of the application record', () => {
  it('R1-16 P6 the field of each post preference: the post, then post_pref_<n>', () => {
    expect(postPreferenceFieldOf(1)).toBe(STANDARD_FIELDS.post);
    expect(postPreferenceFieldOf(2)).toBe('post_pref_2');
    expect(postPreferenceFieldOf(3)).toBe('post_pref_3');
    for (const rank of [0, -1, 1.5, Number.NaN]) {
      expect(() => postPreferenceFieldOf(rank), String(rank)).toThrow(RangeError);
    }
    // kp_si_2023 has the post and a second preference; the 2024 drives have no second preference.
    const ids = (code: string) => new Set(repoDrive(code).rules.form.fields.map((f) => f.id));
    expect(ids('kp_si_2023').has(postPreferenceFieldOf(2))).toBe(true);
    expect(ids('wbp_si_2024').has(postPreferenceFieldOf(1))).toBe(true);
    expect(ids('wbp_si_2024').has(postPreferenceFieldOf(2))).toBe(false);
  });

  it('R1-16 P6 the sports claim field: no drive of the repository has it', () => {
    expect(STANDARD_FIELDS.sportsClaim).toBe('sports');
    for (const code of DRIVE_CODES) {
      const ids = repoDrive(code).rules.form.fields.map((field) => field.id);
      expect(ids, code).not.toContain(STANDARD_FIELDS.sportsClaim);
    }
  });

  it('R1-61 P13 P22 the criminal case field and the exempted category field', () => {
    expect(STANDARD_FIELDS.criminalCase).toBe('criminal_case');
    expect(STANDARD_FIELDS.exemptedCategory).toBe('nco');
  });

  it('TC-R1-164-04 the service group of a horizontal category', () => {
    expect(serviceGroupOf(undefined, 'exsm')).toBe('E');
    expect(serviceGroupOf(null, 'hgnvf')).toBe('H');
    for (const code of ['none', 'agni', 'msp', 'nco', undefined, null, 3]) {
      expect(serviceGroupOf(undefined, code)).toBeUndefined();
    }
    for (const group of ['N', 'C', 'V', 'Q', '']) {
      expect(serviceGroupOf(group, 'exsm')).toBe(group);
    }
  });
});
