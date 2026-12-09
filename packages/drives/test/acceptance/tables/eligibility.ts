/**
 * Tables 75, 76 and 85 and TC-R1-10-86 of the test-case file (doc 07 §6), typed by hand. Each case
 * gives the values that replace the base values of its exam and the expected result. The band of
 * a case is the band of the test-case table "Age bands" for its values; the fee comes from Table 77
 * (`feeOf`) unless the case gives it.
 */
import type { Exam, Values } from './base.js';

/** A test candidate of a table, before the base values and the fee are added. */
export interface AcceptanceCase {
  /** The id without the prefix `c<exam>-`, for example `75-01`. */
  id: string;
  exam: Exam;
  note?: string;
  /** The values that replace the base values of the exam. */
  values: Values;
  /** The keys of the base values that the case leaves out. */
  without?: readonly string[];
  /** The expected result (keys of `expected` of the candidate file). */
  expected: Record<string, unknown>;
  legacy?: Record<string, unknown> | null;
  openPoint?: string;
}

/** The birth date of the cases of Tables 75, 76 and 85 (in the band of each category). */
export const BORN = '1999-06-15';

/** Category, gender, domicile and birth date. */
export function person(category: string, gender: string, domicile: string, born = BORN): Values {
  return { category, gender, domicile_state: domicile, birth_date: born };
}

/** The expected result of a case whose age rule meets the band. */
export function meets(
  overall: 'eligible' | 'not_eligible',
  bandId: string,
  failedRules: readonly string[] = [],
  more: Record<string, unknown> = {},
): Record<string, unknown> {
  return { overall, ageResult: 'meets', bandId, failedRules: [...failedRules], ...more };
}

function case75(
  id: string,
  exam: Exam,
  values: Values,
  overall: 'eligible' | 'not_eligible',
  bandId: string,
  failedRules: readonly string[],
): AcceptanceCase {
  return { id, exam, values, expected: meets(overall, bandId, failedRules) };
}

/** Table 75: not WB needs the category UR (base values, `service_group` N, not departmental). */
export const TABLE_75: readonly AcceptanceCase[] = [
  case75('75-01', 31, person('G', 'M', '10'), 'eligible', 'g', []),
  case75('75-02', 31, person('A', 'M', '10'), 'not_eligible', 'abo', ['domicile_ur']),
  case75('75-03', 31, person('C', 'F', '10'), 'not_eligible', 'ct', ['domicile_ur']),
  case75('75-04', 32, person('G', 'F', '10'), 'eligible', 'g_mf', []),
  case75('75-05', 32, person('B', 'M', '10'), 'not_eligible', 'abo', ['domicile_ur']),
  case75('75-06', 32, person('T', 'T', '10'), 'not_eligible', 'ct', ['domicile_ur']),
  case75('75-07', 33, person('G', 'M', '10'), 'eligible', 'g_mf', []),
  case75('75-08', 33, person('O', 'F', '10'), 'not_eligible', 'abo_mf', ['domicile_ur']),
  {
    id: '75-09',
    exam: 33,
    note: 'O15: doc 07 §4.3 lists E bands for all states; §6 says not WB needs UR',
    values: person('E', 'M', '10'),
    expected: meets('not_eligible', 'g_mf', ['domicile_ur']),
    legacy: { overall: 'not_eligible' },
    openPoint: 'O15',
  },
  case75('75-10', 34, person('G', 'T', '10'), 'eligible', 'g_t', []),
  case75('75-11', 34, person('A', 'F', '10'), 'not_eligible', 'abo_mf', ['domicile_ur']),
  {
    id: '75-12',
    exam: 32,
    note: 'domicile_ur is not in the rule list (its when is false)',
    values: person('A', 'M', '36'),
    expected: meets('eligible', 'abo', [], { rules: [{ ruleId: 'age', outcome: 'meets' }] }),
  },
];

function case76(
  id: string,
  exam: Exam,
  category: string,
  domicile: string,
  overall: 'eligible' | 'not_eligible',
  bandId: string,
  failedRules: readonly string[],
): AcceptanceCase {
  return {
    id,
    exam,
    values: { ...person(category, 'M', domicile), ews: true },
    expected: meets(overall, bandId, failedRules),
  };
}

/**
 * Table 76: EWS (base values, `service_group` N, born 1999-06-15, `ews` true unless the row says
 * otherwise). The table gives no gender: each case has gender M.
 */
export const TABLE_76: readonly AcceptanceCase[] = [
  case76('76-01', 31, 'G', '36', 'eligible', 'g', []),
  case76('76-02', 31, 'G', '10', 'not_eligible', 'g', ['ews_wb']),
  case76('76-03', 31, 'A', '36', 'not_eligible', 'abo', ['ews_ur']),
  case76('76-04', 32, 'G', '36', 'eligible', 'g_mf', []),
  case76('76-05', 32, 'G', '10', 'not_eligible', 'g_mf', ['ews_wb']),
  case76('76-06', 32, 'C', '36', 'not_eligible', 'ct', ['ews_ur']),
  case76('76-07', 32, 'A', '10', 'not_eligible', 'abo', ['domicile_ur', 'ews_wb', 'ews_ur']),
  case76('76-08', 33, 'G', '36', 'eligible', 'g_mf', []),
  {
    id: '76-09',
    exam: 33,
    note: 'O15: doc 07 §6 "and category E"',
    values: { ...person('E', 'M', '36'), ews: true },
    expected: meets('eligible', 'g_mf'),
    legacy: { overall: 'eligible' },
    openPoint: 'O15',
  },
  case76('76-10', 33, 'B', '36', 'not_eligible', 'abo_mf', ['ews_ur']),
  case76('76-11', 34, 'G', '10', 'not_eligible', 'g_mf', ['ews_wb']),
  case76('76-12', 34, 'O', '36', 'not_eligible', 'abo_mf', ['ews_ur']),
  {
    id: '76-13',
    exam: 32,
    note: 'ews false: ews_wb and ews_ur are not in the rule list (O13)',
    values: { ...person('C', 'M', '10'), ews: false },
    expected: meets('not_eligible', 'ct', ['domicile_ur'], {
      rules: [
        { ruleId: 'age', outcome: 'meets' },
        { ruleId: 'domicile_ur', outcome: 'does_not_meet' },
      ],
    }),
    legacy: { overall: 'not_eligible' },
    openPoint: 'O13',
  },
];

/** The band of G, gender M, born 1999-06-15, not departmental, service N, in each exam. */
const G_M_BAND: Readonly<Record<Exam, string>> = { 31: 'g', 32: 'g_mf', 33: 'g_mf', 34: 'g_mf' };

/** 1 case of Table 85 for each exam of the row (G, M, 36, born 1999-06-15 unless the row says). */
function rows85(
  id: string,
  exams: readonly Exam[],
  values: Values,
  expected: (exam: Exam) => Record<string, unknown>,
  without: readonly string[] = [],
): AcceptanceCase[] {
  return exams.map((exam) => {
    const entry: AcceptanceCase = {
      id,
      exam,
      values: { ...person('G', 'M', '36'), ...values },
      expected: expected(exam),
    };
    if (without.length > 0) {
      entry.without = without;
    }
    return entry;
  });
}

/** Departmental, G, M, 36: exam 31 has no departmental band (O16), exam 33 has `dept_g_mf`. */
const DEPT_G_M_BAND: Readonly<Record<Exam, string>> = {
  31: 'g',
  32: 'g_mf',
  33: 'dept_g_mf',
  34: 'g_mf',
};

const eligibleG = (exam: Exam) => meets('eligible', G_M_BAND[exam]);
const errorsG =
  (
    fieldErrors: readonly Record<string, unknown>[],
    bandOf: Readonly<Record<Exam, string>> = G_M_BAND,
  ) =>
  (exam: Exam) =>
    meets('eligible', bandOf[exam], [], { fieldErrors: [...fieldErrors] });

/** Table 85: other rules of doc 07 §6 (base values, G unless the row says, 36, born 1999-06-15). */
export const TABLE_85: readonly AcceptanceCase[] = [
  ...rows85('85-01', [31], { gender: 'F', post_option: 'UB' }, eligibleG),
  ...rows85('85-02', [31], { gender: 'T', post_option: 'UB' }, eligibleG),
  ...rows85('85-03', [31], { gender: 'F', post_option: 'SGT' }, () =>
    meets('not_eligible', 'g', ['post_gender']),
  ),
  ...rows85('85-04', [31], { gender: 'T', post_option: 'AB' }, () =>
    meets('not_eligible', 'g', ['post_gender']),
  ),
  ...rows85(
    '85-05',
    [31],
    { post_option: 'ALL3' },
    errorsG([{ path: 'values.post_pref_2', code: 'required' }]),
  ),
  ...rows85('85-06', [33], { gender: 'F', post_option: 'AB' }, () =>
    meets('not_eligible', 'g_mf', ['post_gender']),
  ),
  ...rows85('85-07', [33], { gender: 'T', post_option: 'AB' }, () => meets('eligible', 'g_t')),
  ...rows85('85-08', [32, 34], { nco: true }, eligibleG),
  ...rows85('85-09', [32, 34], { domicile_state: '10', nco: true }, (exam) =>
    meets('not_eligible', G_M_BAND[exam], ['nco_wb']),
  ),
  ...rows85(
    '85-10',
    [31, 33],
    { nco: true },
    errorsG([{ path: 'values.nco', code: 'unknown_field' }]),
  ),
  ...rows85(
    '85-11',
    [32, 34],
    { msp: true, msp_from: '2021-01-01', msp_to: '2024-01-01' },
    eligibleG,
  ),
  ...rows85(
    '85-12',
    [32, 34],
    { msp: true, msp_from: '2020-12-31', msp_to: '2023-06-30' },
    (exam) => meets('not_eligible', G_M_BAND[exam], ['msp_from_min']),
  ),
  ...rows85(
    '85-13',
    [32, 34],
    { msp: true, msp_from: '2021-06-01', msp_to: '2024-01-02' },
    (exam) => meets('not_eligible', G_M_BAND[exam], ['msp_to_max']),
  ),
  ...rows85(
    '85-14',
    [32, 34],
    { msp: true, msp_from: '2022-01-01', msp_to: '2022-01-01' },
    errorsG([{ path: 'values.msp_to', code: 'cross_field', params: { ruleId: 'msp_order' } }]),
  ),
  ...rows85(
    '85-15',
    [31, 33],
    {},
    errorsG([
      { path: 'values.graduation_year', code: 'required' },
      { path: 'values.hs_year', code: 'required' },
    ]),
    ['hs_year', 'graduation_year'],
  ),
  ...rows85('85-16', [32, 34], { hs_passed: false }, errorsG([]), ['hs_year', 'graduation_year']),
  ...rows85(
    '85-17',
    [31, 33],
    { paper_language: 'EN' },
    errorsG([{ path: 'values.paper_language', code: 'not_in_list' }]),
  ),
  ...rows85(
    '85-18',
    [32, 34],
    { paper_language: 'BN' },
    errorsG([{ path: 'values.paper_language', code: 'unknown_field' }]),
  ),
  ...rows85(
    '85-19-3',
    [31, 33],
    { departmental: true, previous_attempts: 3 },
    errorsG([], DEPT_G_M_BAND),
  ),
  ...rows85(
    '85-19-4',
    [31, 33],
    { departmental: true, previous_attempts: 4 },
    errorsG([{ path: 'values.previous_attempts', code: 'above_max' }], DEPT_G_M_BAND),
  ),
  ...rows85('85-20', [32], { gender: 'T' }, () =>
    meets('eligible', 'g_t', [], { fieldErrors: [] }),
  ),
];

/** The fields that each exam shows for G, M, 36, not departmental, service N (the plan, "Fields"). */
const SHOWN_31 = [
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'ews',
  'departmental',
  'post_option',
  'paper_language',
  'class_x_year',
  'hs_year',
  'graduation_year',
];
const SHOWN_32 = [
  'birth_date',
  'gender',
  'category',
  'domicile_state',
  'ews',
  'service_group',
  'nco',
  'msp',
  'class_x_year',
  'hs_passed',
  'hs_year',
  'graduation_year',
];
const SERVICE_FIELDS = ['service_years', 'service_months', 'service_days'];

/** A list with entries put in after an entry. */
function after(list: readonly string[], entry: string, added: readonly string[]): string[] {
  const at = list.indexOf(entry) + 1;
  return [...list.slice(0, at), ...added, ...list.slice(at)];
}

/** Exams 32, 34: `graduation_year` is not required. Exams 31, 33: each shown field is required. */
function fields(shown: readonly string[], notRequired: readonly string[] = []) {
  return {
    visibleFields: [...shown],
    requiredFields: shown.filter((field) => !notRequired.includes(field)),
  };
}

/** TC-R1-10-86: the fields shown and the fields required (G, 36, born 1999-06-15). */
export const TC_86: readonly AcceptanceCase[] = [
  {
    id: '86-a-n',
    exam: 32,
    note: 'TC-R1-10-86 (a): service N, no service field',
    values: person('G', 'M', '36'),
    expected: meets('eligible', 'g_mf', [], {
      fieldErrors: [],
      ...fields(SHOWN_32, ['graduation_year']),
    }),
  },
  {
    id: '86-a-h',
    exam: 32,
    // Born inside the normal band g_mf: owner rule O4 (2026-12-09) gives the normal band.
    note: 'TC-R1-10-86 (a): service H with 5/0/0, the 3 service fields',
    values: {
      ...person('G', 'M', '36'),
      service_group: 'H',
      service_years: 5,
      service_months: 0,
      service_days: 0,
    },
    expected: meets('eligible', 'g_mf', [], {
      fieldErrors: [],
      ...fields(after(SHOWN_32, 'service_group', SERVICE_FIELDS), ['graduation_year']),
    }),
  },
  {
    id: '86-b',
    exam: 31,
    note: 'TC-R1-10-86 (b): post option ALL3, the second preference',
    values: { ...person('G', 'M', '36'), post_option: 'ALL3', post_pref_2: 'AB' },
    expected: meets('eligible', 'g', [], {
      fieldErrors: [],
      ...fields(after(SHOWN_31, 'post_option', ['post_pref_2'])),
    }),
  },
  {
    id: '86-b',
    exam: 33,
    note: 'TC-R1-10-86 (b): exam 33 has no option "all three" and no post_pref_2 (C12)',
    values: person('G', 'M', '36'),
    expected: meets('eligible', 'g_mf', [], { fieldErrors: [], ...fields(SHOWN_31) }),
  },
  {
    id: '86-c-t',
    exam: 33,
    note: 'TC-R1-10-86 (c): gender T, the transgender declaration',
    values: person('G', 'T', '36'),
    expected: meets('eligible', 'g_t', [], {
      fieldErrors: [],
      ...fields(after(SHOWN_31, 'gender', ['tg_declaration'])),
    }),
  },
  {
    id: '86-c-m',
    exam: 33,
    note: 'TC-R1-10-86 (c): gender M, no transgender declaration',
    values: person('G', 'M', '36'),
    expected: meets('eligible', 'g_mf', [], { fieldErrors: [], ...fields(SHOWN_31) }),
  },
  {
    id: '86-c-t',
    exam: 34,
    note: 'TC-R1-10-86 (c): gender T, the transgender declaration',
    values: person('G', 'T', '36'),
    expected: meets('eligible', 'g_t', [], {
      fieldErrors: [],
      ...fields(after(SHOWN_32, 'gender', ['tg_declaration']), ['graduation_year']),
    }),
  },
  {
    id: '86-c-m',
    exam: 34,
    note: 'TC-R1-10-86 (c): gender M, no transgender declaration',
    values: person('G', 'M', '36'),
    expected: meets('eligible', 'g_mf', [], {
      fieldErrors: [],
      ...fields(SHOWN_32, ['graduation_year']),
    }),
  },
];
