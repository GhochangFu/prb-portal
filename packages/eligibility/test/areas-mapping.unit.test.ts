import { AREA_RESERVED_FIELDS } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it } from 'vitest';
import { NO_CLAIM_VALUES, PROFILE_FIELDS, driveValuesOf } from '../src/mapping.js';
import type { ProfileFacts } from '../src/mapping.js';
import {
  P_HILL,
  P_KALIM,
  P_KURS,
  P_MIRIK,
  P_NOADDR,
  P_OTHER,
  P_PLAIN,
  P_PS55,
  areasOf,
  efr,
  fieldsOf,
  setArea,
  withoutAreas,
  withoutRule,
  yesNoField,
} from './support/areas.js';

/** The value of `hill_area` of the single value set. */
function hillOf(profile: ProfileFacts, rules: RuleConfig): unknown {
  const sets = driveValuesOf(profile, rules);
  expect(sets.length).toBe(1);
  return sets[0]?.hill_area;
}

describe('R1-87 the area value of driveValuesOf', () => {
  const { rules } = efr();

  it('TC-R1-87-01 a hill subdivision gives hill_area true after the other profile keys', () => {
    const sets = driveValuesOf(P_HILL, rules);
    expect(sets).toStrictEqual([
      {
        birth_date: '2000-06-15',
        gender: 'M',
        category: 'G',
        domicile_state: '36',
        hill_area: true,
      },
    ]);
    const plain = efr((config) => {
      withoutAreas(config);
      withoutRule(config);
    }).rules;
    const keys = Object.keys(sets[0] ?? {}).filter((key) => key !== 'hill_area');
    expect(keys).toStrictEqual(Object.keys(driveValuesOf(P_HILL, plain)[0] ?? {}));
  });

  it.each([
    ['P_KURS', P_KURS],
    ['P_KALIM', P_KALIM],
    ['P_MIRIK', P_MIRIK],
  ])('TC-R1-87-02 each subdivision of the list gives true (%s)', (_name, profile) => {
    expect(hillOf(profile, rules)).toBe(true);
  });

  it('TC-R1-87-03 a subdivision that is not in the list gives false', () => {
    expect(hillOf(P_PLAIN, rules)).toBe(false);
  });

  it('TC-R1-87-04 a district list: the district of the profile decides', () => {
    const { rules: byDistrict } = efr((config) => {
      setArea(config, ['8', '22'], []);
    });
    expect(hillOf(P_PLAIN, byDistrict)).toBe(true);
    expect(hillOf(P_KALIM, byDistrict)).toBe(true);
    expect(hillOf(P_PS55, byDistrict)).toBe(false);
  });

  it('TC-R1-87-05 a district list and a subdivision list: either match gives true', () => {
    const { rules: both } = efr((config) => {
      setArea(config, ['22'], ['55']);
    });
    expect(hillOf(P_HILL, both)).toBe(true);
    expect(hillOf(P_KALIM, both)).toBe(true);
    expect(hillOf(P_KURS, both)).toBe(false);
  });

  it('TC-R1-87-06 an address in another state gives false', () => {
    const [set] = driveValuesOf(P_OTHER, rules);
    expect(set !== undefined && Object.hasOwn(set, 'hill_area')).toBe(true);
    expect(set?.hill_area).toBe(false);
    expect(set?.domicile_state).toBe('10');
  });

  it('TC-R1-87-07 no district code and no subdivision code give no key', () => {
    const [set] = driveValuesOf(P_NOADDR, rules);
    expect(set !== undefined && Object.hasOwn(set, 'hill_area')).toBe(false);
    const hill = { ...driveValuesOf(P_HILL, rules)[0] };
    delete hill.hill_area;
    expect(set).toStrictEqual(hill);
  });

  it('TC-R1-87-08 the facts have no name text; another state is always false', () => {
    expect(Object.keys(P_OTHER)).toStrictEqual([
      'dateOfBirth',
      'gender',
      'category',
      'permanentStateCode',
      'permanentDistrictCode',
      'permanentSubdivisionCode',
    ]);
    // The free texts `Darjeeling`, `darjeeling ` and `দার্জিলিং` of 3 profiles of another state
    // have no key in the facts: the 3 facts are the same and each gives false.
    for (const state of ['IN-AS', 'IN-SK', 'IN-BR']) {
      expect(hillOf({ ...P_OTHER, permanentStateCode: state }, rules)).toBe(false);
    }
    const { rules: only55 } = efr((config) => {
      setArea(config, [], ['55']);
    });
    expect(hillOf({ ...P_OTHER, permanentSubdivisionCode: '55' }, only55)).toBe(false);
  });

  it('TC-R1-87-09 the code of the police station is not a fact', () => {
    expect(hillOf(P_PS55, rules)).toBe(false);
  });

  it('TC-R1-87-10 the facts have no active flag; the code decides', () => {
    expect(Object.hasOwn(P_HILL, 'active')).toBe(false);
    expect(hillOf(P_HILL, rules)).toBe(true);
  });

  it('TC-R1-87-11 the list of the drive file decides, not the code', () => {
    const a = efr((config) => {
      setArea(config, [], ['55']);
    }).rules;
    const b = efr((config) => {
      setArea(config, [], ['57']);
    }).rules;
    expect(hillOf(P_PLAIN, a)).toBe(false);
    expect(hillOf(P_PLAIN, b)).toBe(true);
  });

  it('TC-R1-87-12 2 areas give 2 values in the order of the file', () => {
    const { rules: two } = efr((config) => {
      setArea(config, [], ['55']);
      fieldsOf(config).push(yesNoField('border_area'));
      areasOf(config).push({ field: 'border_area', districts: ['7'], subdivisions: [] });
    });
    const [set] = driveValuesOf(P_HILL, two);
    expect(set?.hill_area).toBe(true);
    expect(set?.border_area).toBe(false);
    expect(Object.keys(set ?? {}).slice(-2)).toStrictEqual(['hill_area', 'border_area']);
  });

  it('TC-R1-87-13 each value set of a past OBC drive has the area value', () => {
    const { rules: ab } = efr((config) => {
      const category = fieldsOf(config).find((field) => field.id === 'category') as {
        options: { code: string; label: unknown }[];
      };
      const label = { en: 'OBC', bn: 'ওবিসি' };
      category.options = [
        ...category.options.filter((option) => option.code !== 'O'),
        { code: 'A', label },
        { code: 'B', label },
      ];
    });
    const sets = driveValuesOf({ ...P_HILL, category: 'OBC' }, ab);
    expect(sets.map((set) => set.category)).toStrictEqual(['A', 'B']);
    expect(sets.map((set) => set.hill_area)).toStrictEqual([true, true]);
  });

  it('TC-R1-87-38 an empty list and no key give no area value', () => {
    for (const drive of [
      efr((config) => {
        withoutRule(config);
        (config.rules as Record<string, unknown>).profileAreas = [];
      }),
      efr((config) => {
        withoutRule(config);
        withoutAreas(config);
      }),
    ]) {
      for (const set of driveValuesOf(P_HILL, drive.rules)) {
        expect(Object.hasOwn(set, 'hill_area')).toBe(false);
      }
    }
  });

  it('R1-87 P5 AREA_RESERVED_FIELDS has the profile fields and the claim fields', () => {
    expect([...AREA_RESERVED_FIELDS].sort()).toStrictEqual(
      [...Object.values(PROFILE_FIELDS), ...Object.keys(NO_CLAIM_VALUES)].sort(),
    );
  });

  it('R1-87 P2 an area whose field is not a yes_no field of the form gives no key', () => {
    const base = efr().rules;
    const missing: RuleConfig = {
      ...base,
      profileAreas: [{ field: 'no_such_field', districts: ['8'], subdivisions: ['55'] }],
    };
    const notYesNo: RuleConfig = {
      ...base,
      profileAreas: [{ field: 'birth_date', districts: ['8'], subdivisions: ['55'] }],
    };
    const [a] = driveValuesOf(P_HILL, missing);
    expect(a !== undefined && Object.hasOwn(a, 'no_such_field')).toBe(false);
    const [b] = driveValuesOf(P_HILL, notYesNo);
    expect(b?.birth_date).toBe('2000-06-15');
  });
});
