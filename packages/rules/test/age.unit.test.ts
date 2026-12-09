import { describe, expect, it } from 'vitest';
import { evaluateApplication } from '../src/index.js';
import type { JsonObject } from '../src/types.js';
import {
  bandOf,
  c1,
  fieldConfig,
  fieldOf,
  listOf,
  localText,
  objectOf,
  optionOf,
  parsed,
  s1,
  smallConfig,
} from './support/fixtures.js';

type RuleLike = { ruleId: string };

function rule(result: { eligibility: { rules: RuleLike[] } }, id: string) {
  return result.eligibility.rules.find((r) => r.ruleId === id);
}

function ruleIds(result: { eligibility: { rules: RuleLike[] } }): string[] {
  return result.eligibility.rules.map((r) => r.ruleId);
}

function runWith(change: ((config: JsonObject) => void) | undefined, values: unknown) {
  return evaluateApplication(parsed(s1(change)), values);
}

function setBand(
  id: string,
  change: { minYears?: number; maxYears?: number },
): (config: JsonObject) => void {
  return (config) => {
    Object.assign(bandOf(config, id), change);
  };
}

/**
 * S1 without the normal band `ur`. Owner rule O4 "normal band wins" (2026-12-09, R1-10 PR #36): a
 * UR candidate inside `ur` meets the age check whatever the service claim, so the tests of the
 * service rules remove `ur` and the band `cv` decides.
 */
function withoutUr(config: JsonObject): void {
  const age = objectOf(config, 'age');
  age.bands = listOf(age, 'bands').filter((band) => band.id !== 'ur');
}

function setRef(date: string): (config: JsonObject) => void {
  return (config) => {
    objectOf(config, 'age').referenceDate = date;
  };
}

function both(...changes: ((config: JsonObject) => void)[]): (config: JsonObject) => void {
  return (config) => {
    for (const change of changes) {
      change(config);
    }
  };
}

describe('TC-R1-09-45 includes the 2 ends of the band', () => {
  it.each([
    ['1994-01-01', 'meets'],
    ['2004-01-01', 'meets'],
    ['1993-12-31', 'does_not_meet'],
    ['2004-01-02', 'does_not_meet'],
  ])('gives the outcome for the birth date %s', (birthDate, outcome) => {
    const result = runWith(
      both(setBand('ur', { minYears: 20, maxYears: 30 }), setRef('2024-01-01')),
      c1({ birth_date: birthDate }),
    );
    expect(rule(result, 'age')).toEqual({
      ruleId: 'age',
      bandId: 'ur',
      outcome,
      value: birthDate,
      limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2004-01-01' },
    });
  });
});

describe('TC-R1-09-46 gives the limits of the legacy age table', () => {
  const bands: [string, number, number, string, string][] = [
    ['k1', 18, 30, '1994-01-01', '2006-01-01'],
    ['k2', 18, 33, '1991-01-01', '2006-01-01'],
    ['k3', 18, 33, '1991-01-01', '2006-01-01'],
    ['k4', 18, 35, '1989-01-01', '2006-01-01'],
    ['k5', 18, 38, '1986-01-01', '2006-01-01'],
    ['k6', 20, 30, '1994-01-01', '2004-01-01'],
    ['k7', 20, 33, '1991-01-01', '2004-01-01'],
    ['k8', 20, 35, '1989-01-01', '2004-01-01'],
  ];
  const config = parsed(
    smallConfig(
      [
        fieldConfig('band_key', 'main', 'pick_list', localText('Band', 'ব্যান্ড'), true, {
          options: bands.map(([key]) => optionOf(key, key, key)),
        }),
        fieldConfig('dob', 'main', 'date', localText('Birth', 'জন্ম'), true),
      ],
      {
        age: {
          birthDateField: 'dob',
          referenceDate: '2024-01-01',
          bands: bands.map(([key, minYears, maxYears]) => ({
            id: key,
            when: { op: 'eq', field: 'band_key', value: key },
            minYears,
            maxYears,
          })),
        },
      },
    ),
  );

  it.each(bands)('gives the limits of %s', (key, _min, _max, after, before) => {
    const result = evaluateApplication(config, { band_key: key, dob: '2000-01-01' });
    expect(rule(result, 'age')).toMatchObject({
      bandId: key,
      limits: { bornOnOrAfter: after, bornOnOrBefore: before },
    });
  });
});

describe('TC-R1-09-47 uses the first band that is true', () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ['a', {}, 'ur'],
    ['b', { gender: 'T' }, 'ur_t'],
    ['c', { category: 'OBC-A', gender: 'F' }, 'obc'],
    ['d', { category: 'SC' }, 'scst'],
    ['e', { category: 'ST', gender: 'T' }, 'scst_t'],
    ['f', { sub_category: 'Y', service_years: 15, service_months: 0, service_days: 0 }, 'ex_ye'],
    ['g', { departmental: true }, 'dept'],
  ];

  it.each(cases)('(%s) gives the band %s', (_name, changes, bandId) => {
    const result = runWith(undefined, c1(changes));
    expect(rule(result, 'age')).toMatchObject({ bandId });
  });

  it('(f) gives ur when ex_ye and ur change places', () => {
    const swap = (config: JsonObject) => {
      const age = objectOf(config, 'age');
      const bands = listOf(age, 'bands');
      const ur = bandOf(config, 'ur');
      age.bands = [ur, ...bands.filter((b) => b !== ur)];
    };
    const result = runWith(
      swap,
      c1({ sub_category: 'Y', service_years: 15, service_months: 0, service_days: 0 }),
    );
    expect(rule(result, 'age')).toMatchObject({ bandId: 'ur' });
  });
});

describe('TC-R1-09-48 does not meet when no band applies', () => {
  it('gives no_band', () => {
    const change = (config: JsonObject) => {
      const age = objectOf(config, 'age');
      age.bands = listOf(age, 'bands').filter((b) => b.id !== 'ur_t' && b.id !== 'scst_t');
      for (const id of ['ur', 'scst']) {
        const band = bandOf(config, id);
        band.when = {
          op: 'all',
          of: [band.when as JsonObject, { op: 'in', field: 'gender', values: ['M', 'F'] }],
        };
      }
    };
    const result = runWith(change, c1({ gender: 'T' }));
    expect(rule(result, 'age')).toEqual({
      ruleId: 'age',
      bandId: null,
      outcome: 'does_not_meet',
      reason: 'no_band',
      value: '2000-06-15',
      limits: null,
    });
    expect(result.eligibility.overall).toBe('not_eligible');
  });
});

describe('TC-R1-09-49 handles a reference date on 29 February', () => {
  const ref = setRef('2024-02-29');

  it.each([
    ['1994-03-01', 'meets'],
    ['2006-02-28', 'meets'],
    ['1994-02-28', 'does_not_meet'],
    ['2006-03-01', 'does_not_meet'],
  ])('18 to 30: %s is %s', (birthDate, outcome) => {
    const result = runWith(ref, c1({ birth_date: birthDate }));
    expect(rule(result, 'age')).toMatchObject({
      outcome,
      limits: { bornOnOrAfter: '1994-03-01', bornOnOrBefore: '2006-02-28' },
    });
  });

  it.each([
    ['1992-02-29', 'meets'],
    ['1992-02-28', 'does_not_meet'],
  ])('18 to 32: %s is %s', (birthDate, outcome) => {
    const result = runWith(
      both(ref, setBand('ur', { maxYears: 32 })),
      c1({ birth_date: birthDate }),
    );
    expect(rule(result, 'age')).toMatchObject({
      outcome,
      limits: { bornOnOrAfter: '1992-02-29' },
    });
  });
});

describe('TC-R1-09-50 handles a birth date on 29 February', () => {
  it('(a) does not meet on 28 February 2018', () => {
    const result = runWith(setRef('2018-02-28'), c1({ birth_date: '2000-02-29' }));
    expect(rule(result, 'age')).toMatchObject({
      outcome: 'does_not_meet',
      limits: { bornOnOrBefore: '2000-02-28' },
    });
  });

  it('(b) meets on 1 March 2018', () => {
    const result = runWith(setRef('2018-03-01'), c1({ birth_date: '2000-02-29' }));
    expect(rule(result, 'age')).toMatchObject({
      outcome: 'meets',
      limits: { bornOnOrBefore: '2000-03-01' },
    });
  });

  it('(c) gives unknown for 29 February in a year that is not a leap year', () => {
    const result = runWith(setRef('2024-01-01'), c1({ birth_date: '2001-02-29' }));
    expect(result.fieldErrors).toContainEqual({
      path: 'values.birth_date',
      code: 'invalid_date',
      params: {},
    });
    expect(rule(result, 'age')).toMatchObject({ outcome: 'unknown', value: null });
  });
});

// Owner decision O4 (2026-12-08, PR #36): the legacy whole-years rule. The service is its whole
// years only (the months and the days do not count): min_service compares the years, and
// min_age_after_service compares the age in whole years on the reference date minus those years.
describe('TC-R1-09-51 checks the service length and the age after service', () => {
  const base = { sub_category: 'C' };
  const cases: [string, number, number, number, string, string, string, string][] = [
    ['a', 5, 0, 0, '2000-06-01', '2001-01-01', 'meets', 'meets'],
    ['b', 5, 0, 0, '2001-01-01', '2001-01-01', 'meets', 'meets'],
    ['c', 5, 0, 0, '2001-01-02', '2001-01-01', 'does_not_meet', 'meets'],
    ['d', 3, 6, 15, '2002-06-16', '2003-01-01', 'meets', 'meets'],
    // O4: was does_not_meet with the exact service start 2020-06-16.
    ['e', 3, 6, 15, '2002-06-17', '2003-01-01', 'meets', 'meets'],
    ['e2', 3, 6, 15, '2003-01-02', '2003-01-01', 'does_not_meet', 'meets'],
    ['f', 3, 0, 0, '2000-06-01', '2003-01-01', 'meets', 'meets'],
    // O4: 2 years, 11 months and 29 days is 2 whole years: less than 3.
    ['g', 2, 11, 29, '2000-06-01', '2004-01-01', 'meets', 'does_not_meet'],
  ];

  it.each(cases)(
    '(%s) service %i/%i/%i, birth %s',
    (_name, years, months, days, birth, before, afterOutcome, serviceOutcome) => {
      const result = runWith(
        withoutUr,
        c1({
          ...base,
          service_years: years,
          service_months: months,
          service_days: days,
          birth_date: birth,
        }),
      );
      expect(ruleIds(result)).toEqual([
        'age',
        'min_service',
        'min_age_after_service',
        'min_percent',
      ]);
      expect(rule(result, 'age')).toMatchObject({
        bandId: 'cv',
        limits: { bornOnOrAfter: '1989-01-01', bornOnOrBefore: '2006-01-01' },
      });
      expect(rule(result, 'min_service')).toEqual({
        ruleId: 'min_service',
        outcome: serviceOutcome,
        value: { years },
        limits: { years: 3, months: 0, days: 0 },
      });
      expect(rule(result, 'min_age_after_service')).toEqual({
        ruleId: 'min_age_after_service',
        outcome: afterOutcome,
        value: { birthDate: birth, serviceYears: years },
        limits: { minYears: 18, bornOnOrBefore: before },
      });
    },
  );
});

describe('TC-R1-09-52 gives the service rules only to the bands that have them', () => {
  const home = { sub_category: 'H', birth_date: '1985-03-10' };

  it('(a) gives the 3 rules for a home guard', () => {
    const result = runWith(
      undefined,
      c1({ ...home, service_years: 10, service_months: 0, service_days: 0 }),
    );
    expect(rule(result, 'age')).toEqual({
      ruleId: 'age',
      bandId: 'ex_hv',
      outcome: 'meets',
      value: '1985-03-10',
      limits: { bornOnOrAfter: '1984-01-01', bornOnOrBefore: '2006-01-01' },
    });
    expect(rule(result, 'min_service')).toMatchObject({ outcome: 'meets' });
    expect(rule(result, 'min_age_after_service')).toEqual({
      ruleId: 'min_age_after_service',
      outcome: 'meets',
      // O4: the value holds the whole years of service, not a service start date.
      value: { birthDate: '1985-03-10', serviceYears: 10 },
      limits: { minYears: 18, bornOnOrBefore: '1996-01-01' },
    });
  });

  it('(b) does not meet the service length of 0', () => {
    const result = runWith(
      undefined,
      c1({ ...home, service_years: 0, service_months: 0, service_days: 0 }),
    );
    expect(rule(result, 'min_service')).toMatchObject({ outcome: 'does_not_meet' });
  });

  it('(c) gives no service rule to the band ex_ye', () => {
    const result = runWith(
      undefined,
      c1({
        sub_category: 'Y',
        birth_date: '1985-03-10',
        service_years: 15,
        service_months: 0,
        service_days: 0,
      }),
    );
    expect(ruleIds(result)).toEqual(['age', 'min_percent']);
    expect(rule(result, 'age')).toMatchObject({ bandId: 'ex_ye' });
  });

  it('(d) gives the first day of the band dept', () => {
    const result = runWith(
      undefined,
      c1({ sub_category: 'N', departmental: true, birth_date: '1989-01-01' }),
    );
    expect(rule(result, 'age')).toMatchObject({
      bandId: 'dept',
      outcome: 'meets',
      limits: { bornOnOrAfter: '1989-01-01' },
    });
  });

  it('(e) does not use a hidden service value', () => {
    const result = runWith(undefined, c1({ sub_category: 'N', service_years: 10 }));
    expect(rule(result, 'age')).toMatchObject({ bandId: 'ur' });
    expect(ruleIds(result)).toEqual(['age', 'min_percent']);
    expect(result.valuesUsed).not.toHaveProperty('service_years');
  });
});

describe('TC-R1-09-53 uses the legacy limits of the service length', () => {
  const home = { sub_category: 'H', birth_date: '1985-03-10' };

  it('gives no field error for 40/11/29', () => {
    const result = runWith(
      undefined,
      c1({ ...home, service_years: 40, service_months: 11, service_days: 29 }),
    );
    expect(result.fieldErrors).toEqual([]);
  });

  it('41/0/0 gives above_max and unknown service rules', () => {
    const result = runWith(
      undefined,
      c1({ ...home, service_years: 41, service_months: 0, service_days: 0 }),
    );
    expect(result.fieldErrors).toEqual([
      { path: 'values.service_years', code: 'above_max', params: { max: 40 } },
    ]);
    expect(rule(result, 'min_service')).toEqual({
      ruleId: 'min_service',
      outcome: 'unknown',
      value: null,
      limits: { years: 3, months: 0, days: 0 },
    });
    expect(rule(result, 'min_age_after_service')).toEqual({
      ruleId: 'min_age_after_service',
      outcome: 'unknown',
      value: null,
      limits: { minYears: 18, bornOnOrBefore: null },
    });
  });

  // O4 (owner decision 2026-12-08): the months and the days are not read, so a field error on them
  // does not make the service rules unknown. The field error stays.
  it.each([
    [10, 12, 0, 'service_months', 'above_max', { max: 11 }],
    [10, 0, 30, 'service_days', 'above_max', { max: 29 }],
    [10, -1, 0, 'service_months', 'below_min', { min: 0 }],
  ])(
    '%i/%i/%i gives %s %s and the service rules of 10 years',
    (years, months, days, id, code, params) => {
      const result = runWith(
        undefined,
        c1({ ...home, service_years: years, service_months: months, service_days: days }),
      );
      expect(result.fieldErrors).toEqual([{ path: `values.${id}`, code, params }]);
      expect(rule(result, 'min_service')).toEqual({
        ruleId: 'min_service',
        outcome: 'meets',
        value: { years: 10 },
        limits: { years: 3, months: 0, days: 0 },
      });
      expect(rule(result, 'min_age_after_service')).toEqual({
        ruleId: 'min_age_after_service',
        outcome: 'meets',
        value: { birthDate: '1985-03-10', serviceYears: 10 },
        limits: { minYears: 18, bornOnOrBefore: '1996-01-01' },
      });
    },
  );
});

describe('the service rules without a birth date', () => {
  it('gives min_service on its own and unknown for the age after service', () => {
    const result = runWith(
      undefined,
      c1({ sub_category: 'H', service_years: 10, service_months: 0, service_days: 0 }, [
        'birth_date',
      ]),
    );
    expect(rule(result, 'min_service')).toMatchObject({ outcome: 'meets' });
    expect(rule(result, 'min_age_after_service')).toEqual({
      ruleId: 'min_age_after_service',
      outcome: 'unknown',
      value: null,
      limits: { minYears: 18, bornOnOrBefore: '1996-01-01' },
    });
  });
});

// O4 (owner decision 2026-12-08): only the whole years are read; a start before year 1 cannot
// happen with whole years (reference year 1900 or later, at most 1,000 years of service).
describe('service years that the rules cannot use', () => {
  const number = (id: string) =>
    fieldConfig(id, 'main', 'number', localText(id, id), true, {
      min: -5,
      max: 20_000,
      decimals: 0,
    });
  const config = parsed(
    smallConfig(
      [
        fieldConfig('dob', 'main', 'date', localText('Birth', 'জন্ম'), true),
        number('sy'),
        number('sm'),
        number('sd'),
      ],
      {
        age: {
          birthDateField: 'dob',
          referenceDate: '1900-01-01',
          bands: [
            {
              id: 'b',
              minYears: 18,
              maxYears: 30,
              minAgeAfterService: 18,
              serviceFields: { years: 'sy', months: 'sm', days: 'sd' },
            },
          ],
        },
      },
    ),
  );
  const unknown = {
    ruleId: 'min_age_after_service',
    outcome: 'unknown',
    value: null,
    limits: { minYears: 18, bornOnOrBefore: null },
  };

  it.each([
    ['too many years', 2000, 0, 0],
    ['a negative number', -1, 0, 0],
  ])('gives unknown for %s', (_name, sy, sm, sd) => {
    const result = evaluateApplication(config, { dob: '1850-01-01', sy, sm, sd });
    expect(rule(result, 'min_age_after_service')).toEqual(unknown);
  });
});

// Owner decision O4 (2026-12-08, PR #36): min_service compares the whole years of service with the
// whole years of the limit. The months and the days of the candidate do not count, and a limit
// has 0 months and 0 days (the schema refuses others). Before O4 this test compared dates.
describe('TC-R1-09-70 compares the whole years of service with min_service', () => {
  /** S1 with service fields that permit values that are not normalised, and a limit of years. */
  function serviceConfig(years: number): (config: JsonObject) => void {
    return (config) => {
      withoutUr(config);
      setRef('2024-01-01')(config);
      Object.assign(fieldOf(config, 'service_years'), { min: -5 });
      Object.assign(fieldOf(config, 'service_months'), { min: -5, max: 20 });
      Object.assign(fieldOf(config, 'service_days'), { max: 500 });
      bandOf(config, 'cv').minService = { years, months: 0, days: 0 };
    };
  }

  function minService(limitYears: number, service: [number, number, number]) {
    const [years, months, days] = service;
    const result = runWith(
      serviceConfig(limitYears),
      c1({
        sub_category: 'C',
        birth_date: '2000-06-01',
        service_years: years,
        service_months: months,
        service_days: days,
      }),
    );
    expect(result.fieldErrors).toEqual([]);
    return rule(result, 'min_service');
  }

  it.each([
    [1, 0, 0, 'meets'],
    [1, 11, 29, 'meets'],
    [0, 14, 0, 'does_not_meet'],
    [0, 0, 400, 'does_not_meet'],
    [0, 11, 29, 'does_not_meet'],
  ])('service %i/%i/%i against 1 year gives %s', (years, months, days, outcome) => {
    expect(minService(1, [years, months, days])).toEqual({
      ruleId: 'min_service',
      outcome,
      value: { years },
      limits: { years: 1, months: 0, days: 0 },
    });
  });

  it('a negative service value gives unknown for both service rules, with the value', () => {
    const result = runWith(
      serviceConfig(1),
      c1({
        sub_category: 'C',
        birth_date: '2000-06-01',
        service_years: -1,
        service_months: 0,
        service_days: 0,
      }),
    );
    expect(rule(result, 'min_service')).toEqual({
      ruleId: 'min_service',
      outcome: 'unknown',
      value: { years: -1 },
      limits: { years: 1, months: 0, days: 0 },
    });
    expect(rule(result, 'min_age_after_service')).toMatchObject({ outcome: 'unknown' });
  });
});

describe('TC-R1-10-96 (rules) the normal band wins over a service band', () => {
  // Owner rule O4 "normal band wins" (2026-12-09, R1-10 PR #36): a birth date inside the normal
  // band of the candidate meets the age check whatever the service claim; a service band only
  // extends the upper age limit. S1, reference 2024-01-01: ur 1994-01-01 to 2006-01-01, cv
  // 1989-01-01 to 2006-01-01 (service at least 3 years, age after service at least 18).
  function civic(birth: string, years: number, more: Record<string, unknown> = {}) {
    return runWith(
      undefined,
      c1({
        sub_category: 'C',
        birth_date: birth,
        service_years: years,
        service_months: 0,
        service_days: 0,
        ...more,
      }),
    );
  }

  it('(a) inside the normal band: the normal band, no service rule, eligible', () => {
    const result = civic('1998-06-01', 2);
    expect(ruleIds(result)).toEqual(['age', 'min_percent']);
    expect(rule(result, 'age')).toEqual({
      ruleId: 'age',
      bandId: 'ur',
      outcome: 'meets',
      value: '1998-06-01',
      limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' },
    });
    expect(result.eligibility.overall).toBe('eligible');
  });

  it('(b) outside the normal band with 2 years of service: the service band, not eligible', () => {
    const result = civic('1990-06-01', 2);
    expect(ruleIds(result)).toEqual([
      'age',
      'min_service',
      'min_age_after_service',
      'min_percent',
    ]);
    expect(rule(result, 'age')).toMatchObject({ bandId: 'cv', outcome: 'meets' });
    expect(rule(result, 'min_service')).toMatchObject({ outcome: 'does_not_meet' });
    expect(result.eligibility.overall).toBe('not_eligible');
  });

  it('(c) outside the normal band with 4 years of service: the service band, eligible', () => {
    const result = civic('1990-06-01', 4);
    expect(rule(result, 'age')).toMatchObject({ bandId: 'cv', outcome: 'meets' });
    expect(rule(result, 'min_service')).toMatchObject({ outcome: 'meets' });
    expect(rule(result, 'min_age_after_service')).toEqual({
      ruleId: 'min_age_after_service',
      outcome: 'meets',
      value: { birthDate: '1990-06-01', serviceYears: 4 },
      limits: { minYears: 18, bornOnOrBefore: '2002-01-01' },
    });
    expect(result.eligibility.overall).toBe('eligible');
  });

  it.each([
    ['1994-01-01', 'ur', 2],
    ['1993-12-31', 'cv', 4],
    ['2006-01-01', 'ur', 2],
    ['2006-01-02', 'cv', 4],
  ])('(d) born %s gives the band %s (the 2 ends of the normal band)', (birth, bandId, count) => {
    const result = civic(birth, 0);
    expect(rule(result, 'age')).toMatchObject({ bandId });
    expect(ruleIds(result)).toHaveLength(count);
  });

  it('(e) a band without service rules is not replaced (ex_ye stays)', () => {
    const result = civic('2000-06-15', 15, { sub_category: 'Y' });
    expect(rule(result, 'age')).toMatchObject({ bandId: 'ex_ye', outcome: 'meets' });
  });

  it('(f) a departmental civic volunteer: the band dept is the normal band', () => {
    const result = civic('1990-06-01', 0, { departmental: true });
    expect(ruleIds(result)).toEqual(['age', 'min_percent']);
    expect(rule(result, 'age')).toMatchObject({ bandId: 'dept', outcome: 'meets' });
  });

  it('(g) the normal band is not known (no category): the service band decides', () => {
    const values = c1({
      sub_category: 'C',
      birth_date: '1998-06-01',
      service_years: 2,
      service_months: 0,
      service_days: 0,
    });
    delete (values as Record<string, unknown>).category;
    const result = runWith(undefined, values);
    expect(rule(result, 'age')).toMatchObject({ bandId: 'cv', outcome: 'meets' });
    expect(rule(result, 'min_service')).toMatchObject({ outcome: 'does_not_meet' });
  });

  it('(h) no birth date: the service band, with the age unknown', () => {
    const values = c1({ sub_category: 'C', service_years: 2, service_months: 0, service_days: 0 });
    delete (values as Record<string, unknown>).birth_date;
    const result = runWith(undefined, values);
    expect(rule(result, 'age')).toMatchObject({ bandId: 'cv', outcome: 'unknown' });
  });
});
