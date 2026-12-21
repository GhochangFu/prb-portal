import { NO_CLAIM_VALUES } from '@prb/eligibility';
import type { ProfileFacts } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { profileFormValues } from '../src/profile-values.js';
import {
  DRIVE_CODES,
  PROFILE_KEYS,
  editedDrive,
  obcSplitDrive,
  renamed,
  repoDrive,
} from './support/drives.js';

const CATEGORIES = ['UR', 'SC', 'ST', 'OBC', 'EWS'] as const;
const GENDERS = { male: 'M', female: 'F', transgender: 'T' } as const;
const STATES = { 'IN-WB': '36', 'IN-AS': '10' } as const;
const NOT_FROM_PROFILE = [...Object.keys(NO_CLAIM_VALUES), 'post_option', 'paper_language'];

const DRIVES: { code: string; rules: RuleConfig }[] = [
  ...DRIVE_CODES.map((code) => ({ code, rules: repoDrive(code).rules })),
  { code: 't_obc_split_2024', rules: obcSplitDrive().rules },
];

/** The category code of the test-case row; null: the category is asked (A or B). */
function categoryCode(driveCode: string, category: (typeof CATEGORIES)[number]): string | null {
  switch (category) {
    case 'UR':
      return 'G';
    case 'SC':
      return 'C';
    case 'ST':
      return 'T';
    case 'OBC':
      return driveCode === 't_obc_split_2024' ? null : 'O';
    case 'EWS':
      return driveCode === 'wbp_si_2024' ? 'E' : 'G';
  }
}

function facts(category: string, gender: string, state: string): ProfileFacts {
  return {
    dateOfBirth: '1995-06-15',
    gender,
    category,
    permanentStateCode: state,
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
  };
}

describe('profileFormValues', () => {
  it.each(DRIVES)(
    'TC-R1-14-52 $code: each category, gender and state gives the values of the row',
    ({ code, rules }) => {
      for (const category of CATEGORIES) {
        for (const [gender, genderCode] of Object.entries(GENDERS)) {
          for (const [state, stateCode] of Object.entries(STATES)) {
            const result = profileFormValues(facts(category, gender, state), rules);
            const expectedCategory = categoryCode(code, category);
            const ews = category === 'EWS';
            const values =
              expectedCategory === null
                ? { birth_date: '1995-06-15', gender: genderCode, domicile_state: stateCode, ews }
                : {
                    birth_date: '1995-06-15',
                    gender: genderCode,
                    category: expectedCategory,
                    domicile_state: stateCode,
                    ews,
                  };
            const label = `${code} ${category} ${gender} ${state}`;
            expect(result, label).toStrictEqual({
              values,
              fromProfile: Object.keys(values),
              allowedOptions: expectedCategory === null ? { category: ['A', 'B'] } : {},
            });
            expect(Object.keys(result.values), label).toEqual(Object.keys(values));
            for (const key of NOT_FROM_PROFILE) {
              expect(result.values, label).not.toHaveProperty(key);
              expect(result.fromProfile, label).not.toContain(key);
              expect(result.allowedOptions, label).not.toHaveProperty(key);
            }
          }
        }
      }
    },
  );

  it('TC-R1-14-52 OBC in t_obc_split_2024: no category value, the options A and B are allowed', () => {
    const result = profileFormValues(facts('OBC', 'male', 'IN-WB'), obcSplitDrive().rules);
    expect(result.values).not.toHaveProperty('category');
    expect(result.fromProfile).toEqual(['birth_date', 'gender', 'domicile_state', 'ews']);
    expect(result.allowedOptions).toStrictEqual({ category: ['A', 'B'] });
  });

  it('TC-R1-14-52 the 4 drive files give the 5 profile fields', () => {
    for (const code of DRIVE_CODES) {
      const result = profileFormValues(facts('UR', 'female', 'IN-WB'), repoDrive(code).rules);
      expect(result.fromProfile, code).toEqual(PROFILE_KEYS);
    }
  });

  it('TC-R1-14-52 the result does not depend on the drive code', () => {
    const other = editedDrive('wbp_cons_2024', (config) => {
      renamed(config, 't_other_2030');
    }).rules;
    const rules = repoDrive('wbp_cons_2024').rules;
    for (const category of CATEGORIES) {
      const profile = facts(category, 'transgender', 'IN-AS');
      expect(profileFormValues(profile, other)).toStrictEqual(profileFormValues(profile, rules));
    }
  });

  it('TC-R1-14-52 a profile value that the drive does not know gives no key; never throws', () => {
    const rules = repoDrive('wbp_cons_2024').rules;
    const result = profileFormValues(facts('XX', 'other', 'IN-WB'), rules);
    expect(result).toStrictEqual({
      values: { birth_date: '1995-06-15', domicile_state: '36', ews: false },
      fromProfile: ['birth_date', 'domicile_state', 'ews'],
      allowedOptions: {},
    });
  });
});
