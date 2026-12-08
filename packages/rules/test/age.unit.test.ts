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

describe('TC-R1-09-51 checks the service length and the age after service', () => {
  const base = { sub_category: 'C' };
  const cases: [string, number, number, number, string, string, string, string, string][] = [
    ['a', 5, 0, 0, '2000-06-01', '2019-01-01', '2001-01-01', 'meets', 'meets'],
    ['b', 5, 0, 0, '2001-01-01', '2019-01-01', '2001-01-01', 'meets', 'meets'],
    ['c', 5, 0, 0, '2001-01-02', '2019-01-01', '2001-01-01', 'does_not_meet', 'meets'],
    ['d', 3, 6, 15, '2002-06-16', '2020-06-16', '2002-06-16', 'meets', 'meets'],
    ['e', 3, 6, 15, '2002-06-17', '2020-06-16', '2002-06-16', 'does_not_meet', 'meets'],
    ['f', 3, 0, 0, '2000-06-01', '2021-01-01', '2003-01-01', 'meets', 'meets'],
    ['g', 2, 11, 29, '2000-06-01', '2021-01-03', '2003-01-03', 'meets', 'does_not_meet'],
  ];

  it.each(cases)(
    '(%s) service %i/%i/%i, birth %s',
    (_name, years, months, days, birth, start, before, afterOutcome, serviceOutcome) => {
      const result = runWith(
        undefined,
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
        value: { years, months, days },
        limits: { years: 3, months: 0, days: 0 },
      });
      expect(rule(result, 'min_age_after_service')).toEqual({
        ruleId: 'min_age_after_service',
        outcome: afterOutcome,
        value: { birthDate: birth, serviceStart: start },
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
      value: { birthDate: '1985-03-10', serviceStart: '2014-01-01' },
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

  it.each([
    [41, 0, 0, 'service_years', 'above_max', { max: 40 }],
    [10, 12, 0, 'service_months', 'above_max', { max: 11 }],
    [10, 0, 30, 'service_days', 'above_max', { max: 29 }],
    [10, -1, 0, 'service_months', 'below_min', { min: 0 }],
  ])('%i/%i/%i gives %s %s', (years, months, days, id, code, params) => {
    const result = runWith(
      undefined,
      c1({ ...home, service_years: years, service_months: months, service_days: days }),
    );
    expect(result.fieldErrors).toEqual([{ path: `values.${id}`, code, params }]);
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

describe('service values that the date arithmetic cannot use', () => {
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
    ['a start before year 1', 1000, 12_000, 0],
  ])('gives unknown for %s', (_name, sy, sm, sd) => {
    const result = evaluateApplication(config, { dob: '1850-01-01', sy, sm, sd });
    expect(rule(result, 'min_age_after_service')).toEqual(unknown);
  });
});

describe('TC-R1-09-70 compares the service length of min_service as dates', () => {
  /** S1 with service fields that permit values that are not normalised, and the given limit. */
  function serviceConfig(
    limit: { years: number; months: number; days: number },
    referenceDate = '2024-01-01',
  ): (config: JsonObject) => void {
    return (config) => {
      setRef(referenceDate)(config);
      Object.assign(fieldOf(config, 'service_months'), { min: -5, max: 20 });
      Object.assign(fieldOf(config, 'service_days'), { max: 500 });
      bandOf(config, 'cv').minService = limit;
    };
  }

  function minService(
    limit: { years: number; months: number; days: number },
    referenceDate: string,
    service: [number, number, number],
  ) {
    const [years, months, days] = service;
    const result = runWith(
      serviceConfig(limit, referenceDate),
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

  const ONE_YEAR = { years: 1, months: 0, days: 0 };

  it.each([
    [0, 14, 0, 'meets'],
    [0, 0, 400, 'meets'],
    [0, 0, 365, 'meets'],
    [0, 0, 364, 'does_not_meet'],
    [0, 11, 30, 'does_not_meet'],
    [0, 10, 0, 'does_not_meet'],
  ])('service %i/%i/%i against 1/0/0 gives %s', (years, months, days, outcome) => {
    expect(minService(ONE_YEAR, '2024-01-01', [years, months, days])).toEqual({
      ruleId: 'min_service',
      outcome,
      value: { years, months, days },
      limits: ONE_YEAR,
    });
  });

  it('a negative service value gives unknown for both service rules, with the value', () => {
    const result = runWith(
      serviceConfig(ONE_YEAR),
      c1({
        sub_category: 'C',
        birth_date: '2000-06-01',
        service_years: 2,
        service_months: -1,
        service_days: 0,
      }),
    );
    expect(rule(result, 'min_service')).toEqual({
      ruleId: 'min_service',
      outcome: 'unknown',
      value: { years: 2, months: -1, days: 0 },
      limits: ONE_YEAR,
    });
    expect(rule(result, 'min_age_after_service')).toMatchObject({ outcome: 'unknown' });
  });

  // The limit side: a limit with months or days, and a reference date at the end of a month.
  it.each([
    ['2024-01-01', [1, 6, 0], [1, 6, 0], 'meets'],
    ['2024-01-01', [1, 6, 0], [1, 5, 30], 'does_not_meet'],
    ['2024-01-01', [1, 6, 0], [0, 18, 0], 'meets'],
    ['2023-03-01', [0, 0, 29], [0, 1, 0], 'does_not_meet'],
    ['2023-03-01', [0, 0, 29], [0, 0, 29], 'meets'],
    ['2023-03-01', [0, 0, 29], [0, 0, 28], 'does_not_meet'],
    ['2024-03-31', [0, 1, 0], [0, 0, 31], 'meets'],
    ['2024-03-31', [0, 1, 0], [0, 0, 30], 'does_not_meet'],
    ['2024-03-31', [0, 1, 0], [0, 1, 0], 'meets'],
  ] as [string, [number, number, number], [number, number, number], string][])(
    'reference %s, limit %j, service %j gives %s',
    (referenceDate, [ly, lm, ld], service, outcome) => {
      const limit = { years: ly, months: lm, days: ld };
      expect(minService(limit, referenceDate, service)).toMatchObject({ outcome, limits: limit });
    },
  );
});
