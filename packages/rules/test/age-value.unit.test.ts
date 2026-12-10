import { describe, expect, it } from 'vitest';
import { ageOn, evaluateApplication } from '../src/index.js';
import type { AgeValue } from '../src/index.js';
import { parsed, smallConfig } from './support/fixtures.js';

const PAIRS: [string, string, AgeValue][] = [
  ['1995-06-15', '2024-01-01', { years: 28, months: 6, days: 17 }],
  ['1990-06-15', '2024-01-01', { years: 33, months: 6, days: 17 }],
  ['1995-06-15', '2023-01-01', { years: 27, months: 6, days: 17 }],
  ['1994-01-01', '2024-01-01', { years: 30, months: 0, days: 0 }],
  ['1993-12-31', '2024-01-01', { years: 30, months: 0, days: 1 }],
  ['2006-01-02', '2024-01-01', { years: 17, months: 11, days: 30 }],
  ['2004-02-29', '2022-02-28', { years: 17, months: 11, days: 30 }],
  ['2004-02-29', '2022-03-01', { years: 18, months: 0, days: 1 }],
  ['2000-03-31', '2001-03-01', { years: 0, months: 11, days: 1 }],
  ['2024-01-01', '2024-01-01', { years: 0, months: 0, days: 0 }],
];

const REFERENCE = '2024-01-01';

describe('TC-R1-13-19 (age value) the age in years, months and days', () => {
  it('TC-R1-13-19 (age value) gives the age in years, months and days', () => {
    for (const [birth, reference, expected] of PAIRS) {
      expect(ageOn(birth, reference), `${birth} ${reference}`).toStrictEqual(expected);
    }
    for (const [birth, reference] of [
      ['2024-01-02', '2024-01-01'],
      ['2024-02-30', '2025-01-01'],
      ['1995-6-15', '2024-01-01'],
      ['', ''],
    ] as const) {
      expect(ageOn(birth, reference), `${birth} ${reference}`).toBeNull();
    }
  });

  it('TC-R1-13-19 (age value) agrees with the band limits of the engine', () => {
    const config = parsed(
      smallConfig(
        [
          {
            id: 'born',
            section: 'main',
            type: 'date',
            label: { en: 'Date of birth', bn: 'জন্ম তারিখ' },
            required: true,
          },
        ],
        {
          age: {
            birthDateField: 'born',
            referenceDate: REFERENCE,
            bands: [{ id: 'all', minYears: 18, maxYears: 30 }],
          },
        },
      ),
    );
    const births = [
      ...PAIRS.filter(([, reference]) => reference === REFERENCE).map(([birth]) => birth),
      '2006-01-01',
    ];
    expect(births.length).toBe(7);
    for (const birth of births) {
      const age = ageOn(birth, REFERENCE);
      const inside =
        age !== null &&
        ((age.years >= 18 && age.years <= 29) ||
          (age.years === 30 && age.months === 0 && age.days === 0));
      const result = evaluateApplication(config, { born: birth });
      const rule = result.eligibility.rules.find((entry) => entry.ruleId === 'age');
      expect(rule?.outcome === 'meets', birth).toBe(inside);
    }
  });
});
