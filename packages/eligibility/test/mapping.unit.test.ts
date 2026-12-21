import { OBC_FORM_OPTIONS } from '@prb/drives';
import { CATEGORIES, GENDERS } from '@prb/profile/rules';
import type { Category } from '@prb/profile/rules';
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { CATEGORY_CODES, GENDER_CODES, driveValuesOf } from '../src/mapping.js';
import type { ProfileFacts } from '../src/mapping.js';
import {
  DRIVE_CODES,
  editedDrive,
  fieldOf,
  renamed,
  repoDrive,
  withoutOption,
} from './support/drives.js';

function wb(category: string): ProfileFacts {
  return {
    dateOfBirth: '1995-06-15',
    gender: 'male',
    category,
    permanentStateCode: 'IN-WB',
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
  };
}

/** The category and the ews value of each value set. */
function categorySets(rules: RuleConfig, category: string): { category: unknown; ews: unknown }[] {
  return driveValuesOf(wb(category), rules).map((set) => ({
    category: set.category,
    ews: set.ews,
  }));
}

const KEYS_SI = ['birth_date', 'gender', 'category', 'domicile_state', 'ews', 'departmental'];
const KEYS_CONS = [
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'ews',
  'service_group',
  'nco',
  'msp',
];
const EXPECTED_KEYS: Record<string, string[]> = {
  kp_si_2023: KEYS_SI,
  wbp_si_2024: KEYS_SI,
  kp_cons_2024: KEYS_CONS,
  wbp_cons_2024: KEYS_CONS,
};

describe('TC-R1-13-08 the category of the profile', () => {
  it('TC-R1-13-08 maps each profile category to the option codes of each drive', () => {
    for (const code of DRIVE_CODES) {
      const { rules } = repoDrive(code);
      expect(categorySets(rules, 'UR'), code).toStrictEqual([{ category: 'G', ews: false }]);
      expect(categorySets(rules, 'SC'), code).toStrictEqual([{ category: 'C', ews: false }]);
      expect(categorySets(rules, 'ST'), code).toStrictEqual([{ category: 'T', ews: false }]);
      // Owner decision Q3 (2026-12-10): the drive has the single OBC option O, so OBC is O only.
      expect(categorySets(rules, 'OBC'), code).toStrictEqual([{ category: 'O', ews: false }]);
      const ews = code === 'wbp_si_2024' ? 'E' : 'G';
      expect(categorySets(rules, 'EWS'), code).toStrictEqual([{ category: ews, ews: true }]);
    }
  });

  it('TC-R1-13-08 a past drive with only A and B (no O): OBC is checked as A and as B', () => {
    const past = editedDrive('kp_si_2023', (config) => {
      renamed(config, 't_past_obc');
      withoutOption(config, 'category', 'O');
    });
    expect(categorySets(past.rules, 'OBC')).toStrictEqual([
      { category: 'A', ews: false },
      { category: 'B', ews: false },
    ]);
    expect(CATEGORY_CODES.OBC).toStrictEqual([['O'], ['A', 'B']]);
  });

  it('TC-R1-13-08 the result comes from the option codes, not from the drive code', () => {
    const copy = editedDrive('wbp_si_2024', (config) => {
      renamed(config, 't_copy');
    });
    const original = repoDrive('wbp_si_2024');
    for (const category of CATEGORIES) {
      expect(driveValuesOf(wb(category), copy.rules), category).toStrictEqual(
        driveValuesOf(wb(category), original.rules),
      );
    }
    const withE = editedDrive('kp_cons_2024', (config) => {
      const field = fieldOf(config, 'category') as { options: unknown[] };
      field.options.push({ code: 'E', label: { en: 'EWS', bn: 'ইডব্লিউএস' } });
    });
    expect(categorySets(withE.rules, 'EWS')).toStrictEqual([{ category: 'E', ews: true }]);
  });

  it('TC-R1-13-08 the mapping tables have each value of the profile lists', () => {
    expect(Object.keys(CATEGORY_CODES).sort()).toStrictEqual([...CATEGORIES].sort());
    expect(Object.keys(GENDER_CODES).sort()).toStrictEqual([...GENDERS].sort());
    const categories: readonly Category[] = CATEGORIES;
    expect(categories.length).toBe(5);
  });
});

describe('TC-R1-13-09 the other profile values', () => {
  it('TC-R1-13-09 maps the gender, the state and the birth date, and sets the no-claim values', () => {
    const genders: [string, string][] = [
      ['male', 'M'],
      ['female', 'F'],
      ['transgender', 'T'],
    ];
    const states: [string, string][] = [
      ['IN-WB', '36'],
      ['IN-AS', '10'],
      ['IN-DL', '10'],
    ];
    for (const code of DRIVE_CODES) {
      const { rules } = repoDrive(code);
      for (const [gender, value] of genders) {
        const [set] = driveValuesOf({ ...wb('UR'), gender }, rules);
        expect(set?.gender, `${code} ${gender}`).toBe(value);
      }
      for (const [state, value] of states) {
        const [set] = driveValuesOf({ ...wb('UR'), permanentStateCode: state }, rules);
        expect(set?.domicile_state, `${code} ${state}`).toBe(value);
      }
      const [set] = driveValuesOf(wb('UR'), rules);
      expect(set?.birth_date, code).toBe('1995-06-15');
      expect(Object.keys(set ?? {}), code).toStrictEqual(EXPECTED_KEYS[code]);
      if (code.includes('cons')) {
        expect(set?.service_group, code).toBe('N');
        expect(set?.nco, code).toBe(false);
        expect(set?.msp, code).toBe(false);
      } else {
        expect(set?.departmental, code).toBe(false);
      }
    }
  });

  it('TC-R1-13-09 no other profile value can go in', () => {
    const full = {
      ...wb('UR'),
      name: 'ANIRBAN MONDAL',
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      mobile: '9876543210',
      email: 'anirban@example.test',
      aadhaar: { last4: '2346' },
      education: [{ level: 'madhyamik', board: 'WBBSE', year: 2011 }],
      languages: [{ language: 'bengali', read: true }],
    } as ProfileFacts;
    for (const code of DRIVE_CODES) {
      const { rules } = repoDrive(code);
      const result = driveValuesOf(full, rules);
      expect(Object.keys(result[0] ?? {}), code).toStrictEqual(EXPECTED_KEYS[code]);
      const text = JSON.stringify(result);
      for (const secret of ['MONDAL', '98765', 'example.test', '2346', 'madhyamik', 'bengali']) {
        expect(text.includes(secret), `${code} ${secret}`).toBe(false);
      }
    }
  });

  it('TC-R1-13-09 a value that the lists do not have gives no key', () => {
    for (const code of DRIVE_CODES) {
      const { rules } = repoDrive(code);
      const [noGender] = driveValuesOf({ ...wb('UR'), gender: 'x' }, rules);
      expect(noGender !== undefined && 'gender' in noGender, code).toBe(false);
      const sets = driveValuesOf(wb('OBC-A'), rules);
      expect(sets.length, code).toBe(1);
      expect(sets[0] !== undefined && 'category' in sets[0], code).toBe(false);
      expect(sets[0]?.ews, code).toBe(false);
    }
  });
});

describe('TC-R1-89-11 (codes) the OBC codes of the seat matrix', () => {
  it('TC-R1-89-11 (codes) the option codes of the 2 seat matrix forms are the code sets of OBC', () => {
    expect([OBC_FORM_OPTIONS.single, OBC_FORM_OPTIONS.split]).toStrictEqual(CATEGORY_CODES.OBC);
  });
});
