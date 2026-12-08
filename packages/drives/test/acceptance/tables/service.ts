import type { Exam, Values } from './base.js';

type Outcome = 'meets' | 'does_not_meet' | 'unknown';
type Overall = 'eligible' | 'not_eligible' | 'unknown';

/** A service length `[years, months, days]`. */
export type Service = readonly [number, number, number];

/** A case of Table 72 or Table 73 (reference 2024-01-01). */
export interface ServiceCase {
  id: string;
  service: Service;
  birthDate: string;
  minService: Outcome;
  /** The outcome and the limit `bornOnOrBefore` of `min_age_after_service`, or only `unknown`. */
  ageAfterService: Outcome;
  ageAfterServiceLimit?: string;
  overall: Overall;
  /** Table 72: the field of the error `above_max`. */
  aboveMax?: string;
  /** Table 73: the legacy result (whole years), doc 07 §5 and §8 point 4. */
  legacyOverall?: Overall;
  legacy: string;
}

/** The 2 drives of Table 72 and Table 73: the values and the band. */
export interface ServiceDrive {
  exam: Exam;
  values: Values;
  bandId: string;
}

/** Table 72: exam 32 G, M, H (`hg_g_mf`) and exam 34 A, F, V (`ex_hv`), West Bengal. */
export const TABLE_72_DRIVES: readonly ServiceDrive[] = [
  {
    exam: 32,
    values: { category: 'G', gender: 'M', domicile_state: '36', service_group: 'H' },
    bandId: 'hg_g_mf',
  },
  {
    exam: 34,
    values: { category: 'A', gender: 'F', domicile_state: '36', service_group: 'V' },
    bandId: 'ex_hv',
  },
];

/**
 * Table 72 of the test-case file, typed by hand. Owner decision O4 (2026-12-08, PR #36): only the
 * whole years of service count, so 72-02 (2/11/29) has the limit of 2 years, and 72-09 and 72-10
 * (a field error on the days or the months) use their 2 whole years: min_service does not meet.
 */
export const TABLE_72: readonly ServiceCase[] = [
  {
    id: '72-01',
    service: [3, 0, 0],
    birthDate: '1995-06-15',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacy: '3 ≥ 3; 28 − 3 = 25: eligible',
  },
  {
    id: '72-02',
    service: [2, 11, 29],
    birthDate: '1995-06-15',
    minService: 'does_not_meet',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2004-01-01',
    overall: 'not_eligible',
    legacy: 'ExpYY 2 < 3: not eligible',
  },
  {
    id: '72-03',
    service: [0, 0, 0],
    birthDate: '1995-06-15',
    minService: 'does_not_meet',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2006-01-01',
    overall: 'not_eligible',
    legacy: '0 < 3: not eligible',
  },
  {
    id: '72-04',
    service: [40, 0, 0],
    birthDate: '1995-06-15',
    minService: 'meets',
    ageAfterService: 'does_not_meet',
    ageAfterServiceLimit: '1966-01-01',
    overall: 'not_eligible',
    legacy: '28 − 40 < 18: not eligible',
  },
  {
    id: '72-05',
    service: [3, 0, 0],
    birthDate: '2003-01-01',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '72-06',
    service: [3, 0, 0],
    birthDate: '2003-01-02',
    minService: 'meets',
    ageAfterService: 'does_not_meet',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'not_eligible',
    legacy: '20 − 3 = 17: not eligible',
  },
  {
    id: '72-07',
    service: [4, 0, 0],
    birthDate: '2002-01-01',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2002-01-01',
    overall: 'eligible',
    legacy: '22 − 4 = 18: eligible',
  },
  {
    id: '72-08',
    service: [4, 0, 0],
    birthDate: '2002-01-02',
    minService: 'meets',
    ageAfterService: 'does_not_meet',
    ageAfterServiceLimit: '2002-01-01',
    overall: 'not_eligible',
    legacy: '21 − 4 = 17: not eligible',
  },
  {
    id: '72-09',
    service: [2, 11, 30],
    birthDate: '1995-06-15',
    minService: 'does_not_meet',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2004-01-01',
    overall: 'not_eligible',
    aboveMax: 'service_days',
    legacy: 'the form refuses days above 29',
  },
  {
    id: '72-10',
    service: [2, 12, 0],
    birthDate: '1995-06-15',
    minService: 'does_not_meet',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2004-01-01',
    overall: 'not_eligible',
    aboveMax: 'service_months',
    legacy: 'the form refuses months above 11',
  },
  {
    id: '72-11',
    service: [41, 0, 0],
    birthDate: '1995-06-15',
    minService: 'unknown',
    ageAfterService: 'unknown',
    overall: 'unknown',
    aboveMax: 'service_years',
    legacy: 'the form refuses years above 40',
  },
];

/** Table 73: exam 32 G, M, H (`hg_g_mf`) and exam 34 A, F, C (`cv_abo`), West Bengal. */
export const TABLE_73_DRIVES: readonly ServiceDrive[] = [
  {
    exam: 32,
    values: { category: 'G', gender: 'M', domicile_state: '36', service_group: 'H' },
    bandId: 'hg_g_mf',
  },
  {
    exam: 34,
    values: { category: 'A', gender: 'F', domicile_state: '36', service_group: 'C' },
    bandId: 'cv_abo',
  },
];

/**
 * Table 73 of the test-case file (open point O4), typed by hand. Owner decision O4 (2026-12-08,
 * PR #36): the engine uses the legacy whole-years rule (doc 07 §5, §8 point 4): the age in whole
 * years on 2024-01-01 minus the whole years of service is at least 18, so `bornOnOrBefore` is
 * 2024-01-01 minus 21 years for 3 years of service. Cases 73-02, 73-03, 73-04, 73-07 and 73-08 are
 * now eligible, as in the legacy portal. The legacy result stays next to the engine result.
 */
export const TABLE_73: readonly ServiceCase[] = [
  {
    id: '73-01',
    service: [3, 6, 0],
    birthDate: '2002-07-01',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '73-02',
    service: [3, 6, 0],
    birthDate: '2002-07-02',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '73-03',
    service: [3, 6, 0],
    birthDate: '2002-10-01',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '73-04',
    service: [3, 6, 0],
    birthDate: '2003-01-01',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '73-05',
    service: [3, 6, 0],
    birthDate: '2003-01-02',
    minService: 'meets',
    ageAfterService: 'does_not_meet',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'not_eligible',
    legacyOverall: 'not_eligible',
    legacy: '20 − 3 = 17: not eligible',
  },
  {
    id: '73-06',
    service: [3, 11, 29],
    birthDate: '2002-01-03',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '73-07',
    service: [3, 11, 29],
    birthDate: '2002-01-04',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
  {
    id: '73-08',
    service: [3, 11, 29],
    birthDate: '2003-01-01',
    minService: 'meets',
    ageAfterService: 'meets',
    ageAfterServiceLimit: '2003-01-01',
    overall: 'eligible',
    legacyOverall: 'eligible',
    legacy: '21 − 3 = 18: eligible',
  },
];

/** A case of Table 74 (base values; born 1995-06-15 unless `birthDate` says otherwise). */
export interface GroupCase {
  id: string;
  exam: Exam;
  values: Values;
  overall: Overall;
  ageResult: 'meets' | 'unknown';
  bandId: string | null;
  failedRules: string[];
  fieldErrors: { path: string; code: string }[];
  birthDate: string;
  note?: string;
}

const G_M = { category: 'G', gender: 'M' };
const SERVICE_5: Values = { service_years: 5, service_months: 0, service_days: 0 };

/**
 * Table 74 of the test-case file (doc 07 §5), typed by hand. The overall result of each case
 * follows from its rules (R1-09: a field error alone does not change the overall result).
 *
 * Case 74-01: the table gives "born 1995-06-15" and "`bandId` `g`; `meets`". In exam 31 (reference
 * 2023-01-01, band `g` 1996-01-01 to 2003-01-01, Table 59) that birth date is "Over age". The case
 * keeps its result and uses the birth date 1999-06-15 (in the band) in place of 1995-06-15.
 */
export const TABLE_74: readonly GroupCase[] = [
  {
    id: '74-01',
    exam: 31,
    values: { ...G_M, domicile_state: '36', service_group: 'N' },
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'g',
    failedRules: [],
    fieldErrors: [{ path: 'values.service_group', code: 'unknown_field' }],
    birthDate: '1999-06-15',
    note: 'born 1999-06-15 in place of 1995-06-15 (over age in exam 31)',
  },
  {
    id: '74-02',
    exam: 33,
    values: { ...G_M, domicile_state: '36', service_group: 'N' },
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'g_mf',
    failedRules: [],
    fieldErrors: [{ path: 'values.service_group', code: 'unknown_field' }],
    birthDate: '1995-06-15',
  },
  {
    id: '74-03',
    exam: 32,
    values: { ...G_M, domicile_state: '36', service_group: 'V' },
    overall: 'unknown',
    ageResult: 'unknown',
    bandId: null,
    failedRules: [],
    fieldErrors: [{ path: 'values.service_group', code: 'not_in_list' }],
    birthDate: '1995-06-15',
  },
  {
    id: '74-04',
    exam: 32,
    values: { ...G_M, domicile_state: '10', service_group: 'H', ...SERVICE_5 },
    overall: 'not_eligible',
    ageResult: 'meets',
    bandId: 'hg_g_mf',
    failedRules: ['service_group_wb'],
    fieldErrors: [],
    birthDate: '1995-06-15',
  },
  {
    id: '74-05',
    exam: 32,
    values: { ...G_M, domicile_state: '10', service_group: 'C', ...SERVICE_5 },
    overall: 'not_eligible',
    ageResult: 'meets',
    bandId: 'cv',
    failedRules: ['service_group_wb'],
    fieldErrors: [],
    birthDate: '1995-06-15',
  },
  {
    id: '74-06',
    exam: 32,
    values: { ...G_M, domicile_state: '10', service_group: 'E', ...SERVICE_5 },
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'ex',
    failedRules: [],
    fieldErrors: [],
    birthDate: '1995-06-15',
  },
  {
    id: '74-07',
    exam: 34,
    values: { ...G_M, domicile_state: '10', service_group: 'V', ...SERVICE_5 },
    overall: 'not_eligible',
    ageResult: 'meets',
    bandId: 'ex_hv',
    failedRules: ['service_group_wb'],
    fieldErrors: [],
    birthDate: '1995-06-15',
  },
  {
    id: '74-08',
    exam: 34,
    values: { ...G_M, domicile_state: '36', service_group: 'V', ...SERVICE_5 },
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'ex_hv',
    failedRules: [],
    fieldErrors: [],
    birthDate: '1995-06-15',
  },
  {
    id: '74-09',
    exam: 32,
    values: { ...G_M, domicile_state: '36', service_group: 'N', departmental: true },
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'g_mf',
    failedRules: [],
    fieldErrors: [{ path: 'values.departmental', code: 'unknown_field' }],
    birthDate: '1995-06-15',
  },
  {
    id: '74-10',
    exam: 34,
    values: { ...G_M, domicile_state: '36', service_group: 'N', departmental: true },
    overall: 'eligible',
    ageResult: 'meets',
    bandId: 'g_mf',
    failedRules: [],
    fieldErrors: [{ path: 'values.departmental', code: 'unknown_field' }],
    birthDate: '1995-06-15',
  },
];
