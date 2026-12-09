/**
 * The test candidates of the open points (TC-R1-10-78 to TC-R1-10-84, TC-R1-10-87 to TC-R1-10-89),
 * typed by hand from the test-case file and the item plan (Task 7, "Legacy values of the candidates
 * with an open point"). Each `legacy` value comes from doc 07, never from the engine. The candidates
 * of a test-only copy of a configuration (TC-R1-10-87 (b), (c), TC-R1-10-88) are not in the
 * committed files: the tests run them on their copy.
 */
import { baseValues } from './base.js';
import type { Exam, Values } from './base.js';
import { BORN, meets, person } from './eligibility.js';
import type { AcceptanceCase } from './eligibility.js';
import { FEE_O_E } from './fee.js';

const ALL: readonly Exam[] = [31, 32, 33, 34];

/** The band of the category O, gender M, not departmental, service N, in each exam. */
const O_M_BAND: Readonly<Record<Exam, string>> = {
  31: 'abo',
  32: 'abo',
  33: 'abo_mf',
  34: 'abo_mf',
};
/** The band of the category G, gender M, not departmental, service N, in each exam. */
const G_M_BAND: Readonly<Record<Exam, string>> = { 31: 'g', 32: 'g_mf', 33: 'g_mf', 34: 'g_mf' };
/** The band of the category C, gender M, not departmental, service N, in each exam. */
const C_M_BAND: Readonly<Record<Exam, string>> = { 31: 'ct', 32: 'ct', 33: 'ct_mf', 34: 'ct_mf' };

/**
 * The legacy challan total in paise (doc 07 §7: application fee + processing charge + bank charge
 * Rs. 36): G 306 (exams 31, 33) or 206 (exams 32, 34); C, T 56.
 */
const CHALLAN_G: Readonly<Record<Exam, number>> = { 31: 30600, 32: 20600, 33: 30600, 34: 20600 };
const CHALLAN_C_T = 5600;

/** TC-R1-10-78: the fee of the categories O and E (O5), and no challan channel (O17). */
export const TC_78: readonly AcceptanceCase[] = [
  ...ALL.map((exam) => ({
    id: '78-a-o',
    exam,
    note: 'TC-R1-10-78 (a): category O pays the full fee; no legacy application has O (doc 07 §7.1)',
    values: person('O', 'M', '36'),
    expected: meets('eligible', O_M_BAND[exam], [], { fee: { ...FEE_O_E[exam] } }),
    legacy: null,
    openPoint: 'O5',
  })),
  {
    id: '78-a-e',
    exam: 33,
    note: 'TC-R1-10-78 (a): category E pays the full fee; no legacy application has E (doc 07 §7.1)',
    values: person('E', 'M', '36'),
    expected: meets('eligible', 'g_mf', [], { fee: { ...FEE_O_E[33] } }),
    legacy: null,
    openPoint: 'O5',
  },
  ...ALL.flatMap((exam) => [
    {
      id: '78-b-g',
      exam,
      note: 'TC-R1-10-78 (b): no challan channel; the legacy challan total of G (doc 07 §7)',
      values: person('G', 'M', '36'),
      expected: meets('eligible', G_M_BAND[exam]),
      legacy: { fee: { challan: CHALLAN_G[exam] } },
      openPoint: 'O17',
    },
    {
      id: '78-b-c',
      exam,
      note: 'TC-R1-10-78 (b): no challan channel; the legacy challan total of C, T (doc 07 §7)',
      values: person('C', 'M', '36'),
      expected: meets('eligible', C_M_BAND[exam]),
      legacy: { fee: { challan: CHALLAN_C_T } },
      openPoint: 'O17',
    },
  ]),
];

const LIMITS_33_G_MF = { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2004-01-01' };

function case79(id: string, values: Values, bandId: string, limits: Record<string, string>) {
  return {
    id,
    exam: 33 as const,
    note: 'TC-R1-10-79: the bands of MST_Category, not MST_Category_OLD_EID33 (G 1997-01-01, 20 to 27)',
    values,
    expected: meets('eligible', bandId, [], { limits }),
    legacy: { ageResult: 'meets' },
    openPoint: 'O1',
  };
}

/** TC-R1-10-79: exam 33 uses the bands of MST_Category (O1). Not departmental. */
export const TC_79: readonly AcceptanceCase[] = [
  case79('79-01', person('G', 'M', '36', '1995-06-15'), 'g_mf', LIMITS_33_G_MF),
  case79('79-02', person('G', 'M', '36', '1996-12-31'), 'g_mf', LIMITS_33_G_MF),
  case79('79-03', person('G', 'M', '36', '1997-01-01'), 'g_mf', LIMITS_33_G_MF),
  case79('79-04', person('O', 'F', '36'), 'abo_mf', {
    bornOnOrAfter: '1991-01-01',
    bornOnOrBefore: '2004-01-01',
  }),
  case79('79-05', person('E', 'M', '36'), 'g_mf', LIMITS_33_G_MF),
];

/** Service E with 5/0/0. */
const SERVICE_E_5: Values = {
  service_group: 'E',
  service_years: 5,
  service_months: 0,
  service_days: 0,
};
const LIMITS_EX = { bornOnOrAfter: '1984-01-01', bornOnOrBefore: '2006-01-01' };

function case80(id: string, category: string, born: string, maxAgeEx: number, over: boolean) {
  const ageResult = over ? 'over_age' : 'meets';
  return {
    id,
    exam: 32 as const,
    note: `TC-R1-10-80: the Ex dates give 40 years; MaxAgeEx ${String(maxAgeEx)} would give "Over age"`,
    values: { ...person(category, 'M', '36', born), ...SERVICE_E_5 },
    expected: over
      ? {
          overall: 'not_eligible',
          ageResult,
          bandId: 'ex',
          limits: LIMITS_EX,
          failedRules: ['age'],
        }
      : meets('eligible', 'ex', [], { limits: LIMITS_EX }),
    legacy: { ageResult },
    openPoint: 'O3',
  };
}

/** TC-R1-10-80: the Ex band of exam 32 is 18 to 40 (O3). Service E, 5/0/0, M, 36. */
export const TC_80: readonly AcceptanceCase[] = [
  case80('80-01', 'G', '1984-06-15', 33, false),
  case80('80-02', 'A', '1984-06-15', 36, false),
  case80('80-03', 'C', '1984-06-15', 38, false),
  case80('80-04', 'G', '1984-01-01', 33, false),
  case80('80-05', 'G', '1983-12-31', 33, true),
];

/** Service H with 5/0/0. */
const SERVICE_H_5: Values = {
  service_group: 'H',
  service_years: 5,
  service_months: 0,
  service_days: 0,
};

/** TC-R1-10-81: the Home Guard band: exam 32 the normal band, exam 34 the Ex band (O6). */
export const TC_81: readonly AcceptanceCase[] = [
  {
    id: '81',
    exam: 32,
    note: 'TC-R1-10-81: Home Guard, exam 32: the normal band (doc 07 §5)',
    values: { ...person('G', 'M', '36', '1992-06-15'), ...SERVICE_H_5 },
    expected: {
      overall: 'not_eligible',
      ageResult: 'over_age',
      bandId: 'hg_g_mf',
      limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2006-01-01' },
      failedRules: ['age'],
    },
    legacy: { ageResult: 'over_age' },
    openPoint: 'O6',
  },
  {
    id: '81',
    exam: 34,
    note: 'TC-R1-10-81: Home Guard, exam 34: the Ex band (doc 07 §5)',
    values: { ...person('G', 'M', '36', '1992-06-15'), ...SERVICE_H_5 },
    expected: meets('eligible', 'ex_hv', [], { limits: LIMITS_EX }),
    legacy: { ageResult: 'meets' },
    openPoint: 'O6',
  },
];

/** TC-R1-10-82: no minimum service for ex-servicemen (O7). G, M, 36, service E, born 1990-06-15. */
export const TC_82: readonly AcceptanceCase[] = ([32, 34] as const).flatMap((exam) =>
  [2, 0].map((years) => ({
    id: `82-${String(years)}y`,
    exam,
    note: `TC-R1-10-82: ex-serviceman with service ${String(years)}/0/0 (the legacy minimum 6 is not used)`,
    values: {
      ...person('G', 'M', '36', '1990-06-15'),
      service_group: 'E',
      service_years: years,
      service_months: 0,
      service_days: 0,
    },
    expected: meets('eligible', 'ex', [], { rules: [{ ruleId: 'age', outcome: 'meets' }] }),
    legacy: { overall: 'eligible' },
    openPoint: 'O7',
  })),
);

/** The error of a Class X year above the maximum 2023 of the 4 files. */
const CLASS_X_ABOVE_MAX = { path: 'values.class_x_year', code: 'above_max', params: { max: 2023 } };
/** Exams 31, 33: HS 2 years after Class X (O10); with Class X 2023, no HS year can meet it. */
const HS_AFTER_X = {
  path: 'values.hs_year',
  code: 'cross_field',
  params: { ruleId: 'hs_after_x' },
};

/**
 * TC-R1-10-83: the Class X year has a fixed maximum 2023 (O9). G, M, 36. The legacy limit: exam 31
 * "≤ current year" (2023), exams 32 to 34 "< current year" (2024), doc 07 §6 and §8 point 9.
 */
export const TC_83: readonly AcceptanceCase[] = ALL.flatMap((exam) => {
  const hsCheck = exam === 31 || exam === 33;
  return [
    {
      id: '83-2023',
      exam,
      note: hsCheck
        ? 'TC-R1-10-83: Class X 2023 is accepted; HS 2017 is not 2 years after it (O10, a check that legacy ran only in the browser)'
        : 'TC-R1-10-83: Class X 2023 is accepted',
      values: { ...person('G', 'M', '36'), class_x_year: 2023 },
      expected: meets('eligible', G_M_BAND[exam], [], {
        fieldErrors: hsCheck ? [HS_AFTER_X] : [],
      }),
      legacy: { fieldErrors: [] },
      openPoint: 'O9',
    },
    {
      id: '83-2024',
      exam,
      note: 'TC-R1-10-83: Class X 2024 is above the maximum 2023',
      values: { ...person('G', 'M', '36'), class_x_year: 2024 },
      expected: meets('eligible', G_M_BAND[exam], [], { fieldErrors: [CLASS_X_ABOVE_MAX] }),
      legacy: { fieldErrors: [CLASS_X_ABOVE_MAX] },
      openPoint: 'O9',
    },
  ];
});

/** TC-R1-10-84: the HS and graduation checks run in the engine (O10). G, M, 36. */
export const TC_84: readonly AcceptanceCase[] = [
  ...([31, 33] as const).flatMap((exam) => [
    {
      id: '84-a',
      exam,
      note: 'TC-R1-10-84 (a): HS 2016 is not 2 years after Class X 2015; the legacy server accepted it',
      values: { ...person('G', 'M', '36'), class_x_year: 2015, hs_year: 2016 },
      expected: meets('eligible', G_M_BAND[exam], [], { fieldErrors: [HS_AFTER_X] }),
      legacy: { fieldErrors: [] },
      openPoint: 'O10',
    },
    {
      id: '84-b',
      exam,
      note: 'TC-R1-10-84 (b): HS 2017, 2 years after Class X 2015',
      values: { ...person('G', 'M', '36'), class_x_year: 2015, hs_year: 2017 },
      expected: meets('eligible', G_M_BAND[exam], [], { fieldErrors: [] }),
    },
    {
      id: '84-c',
      exam,
      note: 'TC-R1-10-84 (c): graduation 2018 is not 2 years after HS 2017; the legacy server accepted it',
      values: { ...person('G', 'M', '36'), hs_year: 2017, graduation_year: 2018 },
      expected: meets('eligible', G_M_BAND[exam], [], {
        fieldErrors: [
          {
            path: 'values.graduation_year',
            code: 'cross_field',
            params: { ruleId: 'grad_after_hs' },
          },
        ],
      }),
      legacy: { fieldErrors: [] },
      openPoint: 'O10',
    },
    {
      id: '84-d',
      exam,
      note: 'TC-R1-10-84 (d): graduation 2019, 2 years after HS 2017',
      values: { ...person('G', 'M', '36'), hs_year: 2017, graduation_year: 2019 },
      expected: meets('eligible', G_M_BAND[exam], [], { fieldErrors: [] }),
    },
  ]),
  {
    id: '84-e',
    exam: 33,
    note: 'TC-R1-10-84 (e): not departmental; previous_attempts is not shown and not used',
    values: { ...person('G', 'M', '36'), departmental: false, previous_attempts: 2 },
    expected: meets('eligible', 'g_mf', [], { fieldErrors: [] }),
  },
  {
    id: '84-f',
    exam: 33,
    note: 'TC-R1-10-84 (f): departmental; previous_attempts is shown and used',
    values: { ...person('G', 'M', '36'), departmental: true, previous_attempts: 2 },
    expected: meets('eligible', 'dept_g_mf', [], { fieldErrors: [] }),
  },
];

/** TC-R1-10-87 (a): born on 29 February with the committed configurations (G, M, 36). */
export const TC_87_A: readonly AcceptanceCase[] = [
  {
    id: '87-a-2000',
    exam: 32,
    note: 'TC-R1-10-87 (a): born 2000-02-29',
    values: person('G', 'M', '36', '2000-02-29'),
    expected: meets('eligible', 'g_mf'),
  },
  {
    id: '87-a-2004',
    exam: 32,
    note: 'TC-R1-10-87 (a): born 2004-02-29',
    values: person('G', 'M', '36', '2004-02-29'),
    expected: meets('eligible', 'g_mf'),
  },
  {
    id: '87-a-2004',
    exam: 33,
    note: 'TC-R1-10-87 (a): born 2004-02-29, after B = 2004-01-01',
    values: person('G', 'M', '36', '2004-02-29'),
    expected: {
      overall: 'not_eligible',
      ageResult: 'under_age',
      bandId: 'g_mf',
      limits: LIMITS_33_G_MF,
      failedRules: ['age'],
    },
  },
];

/** TC-R1-10-89: a rule with a false when (O13), a fee row with an unknown when (O14). Exam 32. */
export const TC_89: readonly AcceptanceCase[] = [
  {
    id: '89-a',
    exam: 32,
    note: 'TC-R1-10-89 (a): each rule other than age has a false when',
    values: person('G', 'M', '36'),
    expected: meets('eligible', 'g_mf', [], { rules: [{ ruleId: 'age', outcome: 'meets' }] }),
    legacy: { overall: 'eligible' },
    openPoint: 'O13',
  },
  {
    id: '89-b',
    exam: 32,
    note: 'TC-R1-10-89 (b): no category; the fee rows need it',
    values: { gender: 'M', domicile_state: '36', birth_date: BORN },
    expected: {
      overall: 'unknown',
      ageResult: 'unknown',
      bandId: null,
      rules: [{ ruleId: 'age', outcome: 'unknown' }],
      failedRules: [],
      unknownRules: ['age'],
      fieldErrors: [{ path: 'values.category', code: 'required', params: {} }],
      fee: { code: 'missing_value', params: { fields: ['category'] } },
    },
    legacy: { overall: 'unknown' },
    openPoint: 'O14',
  },
];

/** A candidate of a test-only copy: its id, values, expected result and open point. */
export interface CopyCase {
  id: string;
  note: string;
  values: Values;
  expected: Record<string, unknown>;
  legacy?: Record<string, unknown> | null;
  openPoint?: string;
}

const G_FULL_32 = { rowId: 'fee_full', online: 17000, esahaj: 19300 };

/**
 * TC-R1-10-87 (b): a test-only copy of exam 32 with the reference date 2024-02-29 (O11). G, M, 36.
 * The band g_mf (18 to 30): 2024-02-29 − 30 years goes forward to 1994-03-01, − 18 years goes back
 * to 2006-02-28.
 */
export const TC_87_B_REFERENCE = '2024-02-29';
const LIMITS_87_B = { bornOnOrAfter: '1994-03-01', bornOnOrBefore: '2006-02-28' };

export const TC_87_B: readonly CopyCase[] = [
  {
    id: 'c32-87-b-2006-02-28',
    note: 'TC-R1-10-87 (b): born on bornOnOrBefore',
    values: { ...baseValues(32), ...person('G', 'M', '36', '2006-02-28') },
    expected: meets('eligible', 'g_mf', [], { limits: LIMITS_87_B, fee: G_FULL_32 }),
    legacy: null,
    openPoint: 'O11',
  },
  {
    id: 'c32-87-b-1994-02-28',
    note: 'TC-R1-10-87 (b): born 1 day before bornOnOrAfter',
    values: { ...baseValues(32), ...person('G', 'M', '36', '1994-02-28') },
    expected: {
      overall: 'not_eligible',
      ageResult: 'over_age',
      bandId: 'g_mf',
      limits: LIMITS_87_B,
      failedRules: ['age'],
      fee: G_FULL_32,
    },
    legacy: null,
    openPoint: 'O11',
  },
  {
    id: 'c32-87-b-1994-03-01',
    note: 'TC-R1-10-87 (b): born on bornOnOrAfter',
    values: { ...baseValues(32), ...person('G', 'M', '36', '1994-03-01') },
    expected: meets('eligible', 'g_mf', [], { limits: LIMITS_87_B, fee: G_FULL_32 }),
    legacy: null,
    openPoint: 'O11',
  },
];

/**
 * TC-R1-10-87 (c): test-only copies of exam 32 with the references 2018-02-28 and 2018-03-01, the
 * band g_mf (18 to 30), born 2000-02-29: the birthday is on 1 March (doc 07 §3; legacy is the same).
 */
export const TC_87_C: readonly (CopyCase & { reference: string })[] = [
  {
    reference: '2018-02-28',
    id: 'c32-87-c-2018-02-28',
    note: 'TC-R1-10-87 (c): reference 2018-02-28, born 2000-02-29',
    values: { ...baseValues(32), ...person('G', 'M', '36', '2000-02-29') },
    expected: {
      overall: 'not_eligible',
      ageResult: 'under_age',
      bandId: 'g_mf',
      limits: { bornOnOrAfter: '1988-02-28', bornOnOrBefore: '2000-02-28' },
      failedRules: ['age'],
      fee: G_FULL_32,
    },
  },
  {
    reference: '2018-03-01',
    id: 'c32-87-c-2018-03-01',
    note: 'TC-R1-10-87 (c): reference 2018-03-01, born 2000-02-29',
    values: { ...baseValues(32), ...person('G', 'M', '36', '2000-02-29') },
    expected: meets('eligible', 'g_mf', [], {
      limits: { bornOnOrAfter: '1988-03-01', bornOnOrBefore: '2000-03-01' },
      fee: G_FULL_32,
    }),
  },
];

/** TC-R1-10-88 (a): the 2 drives, their values and their band (born 1990-06-15, outside the normal band). */
export const TC_88_A_DRIVES: readonly {
  exam: 32 | 34;
  values: Values;
  bandId: string;
  fee: Record<string, unknown>;
}[] = [
  {
    exam: 32,
    values: { ...person('G', 'M', '36', '1990-06-15'), service_group: 'C' },
    bandId: 'cv',
    fee: G_FULL_32,
  },
  {
    exam: 34,
    values: { ...person('A', 'F', '36', '1990-06-15'), service_group: 'H' },
    bandId: 'ex_hv',
    fee: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
  },
];
/** TC-R1-10-88 (a): the service years, months and days of the loop (36 cases for each year). */
export const TC_88_A_YEARS = [3, 2] as const;
export const TC_88_A_MONTHS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
export const TC_88_A_DAYS = [0, 28, 29] as const;

/**
 * TC-R1-10-88 (b): a test-only copy of exam 34 with the reference 2024-03-31 (O12). A, F, 36,
 * service H 16/1/0. O12 follows the owner decision O4 (2026-12-08): whole years. The month of the
 * service does not count, so `min_age_after_service` has `bornOnOrBefore` 2024-03-31 − 34 years =
 * 1990-03-31. Legacy: born 1990-03-01 is 34 on 2024-03-31; 34 − 16 = 18: eligible. Born 1990-04-01
 * is 33; 33 − 16 = 17: not eligible. Owner rule O4 "normal band wins" (2026-12-09): the service
 * rules apply only outside the normal band `abo_mf` (born on or after 1991-03-31 for this
 * reference), so each birth date is in 1990.
 */
export const TC_88_B_REFERENCE = '2024-03-31';

function case88b(born: string, outcome: 'meets' | 'does_not_meet'): CopyCase {
  const eligible = outcome === 'meets';
  return {
    id: `c34-88-b-${born}`,
    note: `TC-R1-10-88 (b): reference 2024-03-31, service 16/1/0, born ${born}`,
    values: {
      ...baseValues(34),
      ...person('A', 'F', '36', born),
      service_group: 'H',
      service_years: 16,
      service_months: 1,
      service_days: 0,
    },
    expected: {
      overall: eligible ? 'eligible' : 'not_eligible',
      ageResult: 'meets',
      bandId: 'ex_hv',
      limits: { bornOnOrAfter: '1984-03-31', bornOnOrBefore: '2006-03-31' },
      rules: [
        { ruleId: 'age', outcome: 'meets' },
        { ruleId: 'min_service', outcome: 'meets', limits: { years: 3, months: 0, days: 0 } },
        {
          ruleId: 'min_age_after_service',
          outcome,
          limits: { minYears: 18, bornOnOrBefore: '1990-03-31' },
        },
        { ruleId: 'service_group_wb', outcome: 'meets' },
      ],
      failedRules: eligible ? [] : ['min_age_after_service'],
      fee: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
    },
  };
}

export const TC_88_B: readonly CopyCase[] = [
  case88b('1990-02-28', 'meets'),
  { ...case88b('1990-03-01', 'meets'), legacy: { overall: 'eligible' }, openPoint: 'O12' },
  {
    ...case88b('1990-04-01', 'does_not_meet'),
    legacy: { overall: 'not_eligible' },
    openPoint: 'O12',
  },
];

/** The candidates with an open point that run only on a test-only copy (TC-R1-10-87 (b), -88 (b)). */
export const COPY_OPEN_POINT_CASES: readonly CopyCase[] = [...TC_87_B, ...TC_88_B];
