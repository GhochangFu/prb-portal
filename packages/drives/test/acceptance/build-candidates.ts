/**
 * Makes the candidate lists of the 4 acceptance drives from the tables of `tables/`, which are typed
 * by hand from the test-case file. This module never calls `@prb/rules` or `@prb/drives`: each
 * expected value comes from a table, never from the engine.
 */
import { DRIVE_CODE, GAP_FIELDS, baseValues, examOf } from './tables/base.js';
import type { Exam, Values } from './tables/base.js';
import { TABLE_75, TABLE_76, TABLE_85, TC_86 } from './tables/eligibility.js';
import type { AcceptanceCase } from './tables/eligibility.js';
import { FEE_CASES, feeOf } from './tables/fee.js';
import {
  LEGACY_CASES,
  LEGACY_EXPECTED,
  LEGACY_PERSON,
  legacyValues,
  withLegacyFields,
} from './tables/legacy-fields.js';
import { notConfiguredOf } from './tables/not-configured.js';
import {
  TC_78,
  TC_79,
  TC_80,
  TC_81,
  TC_82,
  TC_83,
  TC_84,
  TC_87_A,
  TC_89,
} from './tables/open-points.js';
import { P6_TABLES } from './tables/p6.js';
import type { BandRow, BandTable } from './tables/p6.js';
import { AGE_AFTER_SERVICE_LIMIT, P6S_TABLES } from './tables/p6s.js';
import {
  TABLE_72,
  TABLE_72_DRIVES,
  TABLE_73,
  TABLE_73_DRIVES,
  TABLE_74,
} from './tables/service.js';
import type { ServiceCase, ServiceDrive } from './tables/service.js';

/** A test candidate as the candidate file holds it. */
export interface CandidateSource {
  id: string;
  note?: string;
  values: Values;
  expected: Record<string, unknown>;
  legacy?: Record<string, unknown> | null;
  openPoint?: string;
}

/** The limits of the rule `min_service` of each band with "svc" (3 years). */
const MIN_SERVICE_LIMITS = { years: 3, months: 0, days: 0 };
/** `minAgeAfterService` of each band with "svc". */
const MIN_AGE_AFTER_SERVICE = 18;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function pad(value: number, size: number): string {
  return String(value).padStart(size, '0');
}

/** The date 1 day before (`-1`) or after (`+1`) a date `YYYY-MM-DD` (integer arithmetic). */
export function shiftDay(date: string, delta: -1 | 1): string {
  const match = DATE.exec(date);
  if (match === null) {
    throw new Error(`not a date: ${date}`);
  }
  let year = Number(match[1]);
  let month = Number(match[2]);
  let day = Number(match[3]) + delta;
  if (day < 1) {
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    day = daysInMonth(year, month);
  } else if (day > daysInMonth(year, month)) {
    day = 1;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

type Side = 'a-minus' | 'a' | 'a-plus' | 'b-minus' | 'b' | 'b-plus';

/** The 6 edges of a band row (test-case file, "Edge patterns of the acceptance tables"). */
const SIDES: readonly { side: Side; label: string; birth: (row: BandRow) => string }[] = [
  { side: 'a-minus', label: 'A - 1 day', birth: (row) => shiftDay(row.a, -1) },
  { side: 'a', label: 'A', birth: (row) => row.a },
  { side: 'a-plus', label: 'A + 1 day', birth: (row) => shiftDay(row.a, 1) },
  { side: 'b-minus', label: 'B - 1 day', birth: (row) => shiftDay(row.b, -1) },
  { side: 'b', label: 'B', birth: (row) => row.b },
  { side: 'b-plus', label: 'B + 1 day', birth: (row) => shiftDay(row.b, 1) },
];

/** Pattern P6: the age result, the overall result and the failed rules of each edge. */
const P6: Readonly<Record<Side, { ageResult: string; overall: string; failedRules: string[] }>> = {
  'a-minus': { ageResult: 'over_age', overall: 'not_eligible', failedRules: ['age'] },
  a: { ageResult: 'meets', overall: 'eligible', failedRules: [] },
  'a-plus': { ageResult: 'meets', overall: 'eligible', failedRules: [] },
  'b-minus': { ageResult: 'meets', overall: 'eligible', failedRules: [] },
  b: { ageResult: 'meets', overall: 'eligible', failedRules: [] },
  'b-plus': { ageResult: 'under_age', overall: 'not_eligible', failedRules: ['age'] },
};

/** Pattern P6S: the same, with the service of each edge (A side 5/0/0, B side 3/0/0). */
const P6S: Readonly<
  Record<
    Side,
    {
      ageResult: string;
      overall: string;
      failedRules: string[];
      serviceYears: number;
      ageAfterService: 'meets' | 'does_not_meet';
    }
  >
> = {
  'a-minus': {
    ageResult: 'over_age',
    overall: 'not_eligible',
    failedRules: ['age'],
    serviceYears: 5,
    ageAfterService: 'meets',
  },
  a: {
    ageResult: 'meets',
    overall: 'eligible',
    failedRules: [],
    serviceYears: 5,
    ageAfterService: 'meets',
  },
  'a-plus': {
    ageResult: 'meets',
    overall: 'eligible',
    failedRules: [],
    serviceYears: 5,
    ageAfterService: 'meets',
  },
  'b-minus': {
    ageResult: 'meets',
    overall: 'not_eligible',
    failedRules: ['min_age_after_service'],
    serviceYears: 3,
    ageAfterService: 'does_not_meet',
  },
  b: {
    ageResult: 'meets',
    overall: 'not_eligible',
    failedRules: ['min_age_after_service'],
    serviceYears: 3,
    ageAfterService: 'does_not_meet',
  },
  'b-plus': {
    ageResult: 'under_age',
    overall: 'not_eligible',
    failedRules: ['age', 'min_age_after_service'],
    serviceYears: 3,
    ageAfterService: 'does_not_meet',
  },
};

/** The values of a band row: base values, the values of the table, then the row. */
function rowValues(table: BandTable, row: BandRow, birthDate: string): Values {
  const values: Values = {
    ...baseValues(table.exam),
    ...table.values,
    category: row.category,
    gender: row.gender,
    domicile_state: row.domicile,
    birth_date: birthDate,
  };
  if (row.serviceGroup !== undefined) {
    values.service_group = row.serviceGroup;
  }
  return values;
}

function limitsOf(row: BandRow): Record<string, string> {
  return { bornOnOrAfter: row.a, bornOnOrBefore: row.b };
}

/** The 6 candidates of a P6 row. */
function p6Candidates(table: BandTable, row: BandRow): CandidateSource[] {
  return SIDES.map(({ side, label, birth }) => {
    const edge = P6[side];
    const candidate: CandidateSource = {
      id: `c${String(table.exam)}-${row.row}-${side}`,
      note: `Table ${String(table.table)} row ${row.row}, ${label}`,
      values: rowValues(table, row, birth(row)),
      expected: {
        overall: edge.overall,
        ageResult: edge.ageResult,
        bandId: row.band,
        limits: limitsOf(row),
        failedRules: edge.failedRules,
        fieldErrors: [],
        fee: feeOf(table.exam, row.category),
        requiredDocuments: [],
      },
    };
    if (table.openPoint !== undefined) {
      candidate.legacy = { ageResult: edge.ageResult };
      candidate.openPoint = table.openPoint;
    }
    return candidate;
  });
}

/** The normal band of a P6S row when the birth date is inside it (both ends included). */
function normalOf(row: BandRow, birthDate: string): BandRow['normal'] | undefined {
  const normal = row.normal;
  return normal !== undefined && normal.a <= birthDate && birthDate <= normal.b
    ? normal
    : undefined;
}

/** The 6 candidates of a P6S row. */
function p6sCandidates(table: BandTable, row: BandRow): CandidateSource[] {
  return SIDES.map(({ side, label, birth }) => {
    const edge = P6S[side];
    const normal = normalOf(row, birth(row));
    if (normal !== undefined) {
      // Owner rule O4 "normal band wins" (2026-12-09): the normal band, no service rule.
      return {
        id: `c${String(table.exam)}-${row.row}-${side}`,
        note: `Table ${String(table.table)} row ${row.row}, ${label}, service ${String(edge.serviceYears)}/0/0, inside the normal band ${normal.band}`,
        values: {
          ...rowValues(table, row, birth(row)),
          service_years: edge.serviceYears,
          service_months: 0,
          service_days: 0,
        },
        expected: {
          overall: 'eligible',
          ageResult: 'meets',
          bandId: normal.band,
          limits: { bornOnOrAfter: normal.a, bornOnOrBefore: normal.b },
          rules: [
            { ruleId: 'age', outcome: 'meets' },
            { ruleId: 'service_group_wb', outcome: 'meets' },
          ],
          failedRules: [],
          fieldErrors: [],
          fee: feeOf(table.exam, row.category),
          requiredDocuments: [],
        },
      };
    }
    const bornOnOrBefore =
      edge.serviceYears === 5 ? AGE_AFTER_SERVICE_LIMIT.a : AGE_AFTER_SERVICE_LIMIT.b;
    return {
      id: `c${String(table.exam)}-${row.row}-${side}`,
      note: `Table ${String(table.table)} row ${row.row}, ${label}, service ${String(edge.serviceYears)}/0/0`,
      values: {
        ...rowValues(table, row, birth(row)),
        service_years: edge.serviceYears,
        service_months: 0,
        service_days: 0,
      },
      expected: {
        overall: edge.overall,
        ageResult: edge.ageResult,
        bandId: row.band,
        limits: limitsOf(row),
        rules: [
          { ruleId: 'age', outcome: edge.failedRules.includes('age') ? 'does_not_meet' : 'meets' },
          { ruleId: 'min_service', outcome: 'meets', limits: MIN_SERVICE_LIMITS },
          {
            ruleId: 'min_age_after_service',
            outcome: edge.ageAfterService,
            limits: { minYears: MIN_AGE_AFTER_SERVICE, bornOnOrBefore },
          },
          { ruleId: 'service_group_wb', outcome: 'meets' },
        ],
        failedRules: edge.failedRules,
        fieldErrors: [],
        fee: feeOf(table.exam, row.category),
        requiredDocuments: [],
      },
    };
  });
}

/** The candidates of TC-R1-10-60 (exam 31, departmental, O16). */
function tc60Candidates(): CandidateSource[] {
  const base = { ...baseValues(31), departmental: true, domicile_state: '36' };
  const overAgeG = {
    overall: 'not_eligible',
    ageResult: 'over_age',
    bandId: 'g',
    limits: { bornOnOrAfter: '1996-01-01', bornOnOrBefore: '2003-01-01' },
    failedRules: ['age'],
  };
  return [
    {
      id: 'c31-60-a',
      note: 'TC-R1-10-60 (a): departmental, G, M, born 1990-06-15 (the OA date 1988-01-01 is not used)',
      values: { ...base, category: 'G', gender: 'M', birth_date: '1990-06-15' },
      expected: { ...overAgeG, fieldErrors: [], fee: feeOf(31, 'G'), requiredDocuments: [] },
      legacy: { ageResult: 'over_age' },
      openPoint: 'O16',
    },
    {
      id: 'c31-60-b',
      note: 'TC-R1-10-60 (b): departmental, G, M, born 1996-01-01',
      values: { ...base, category: 'G', gender: 'M', birth_date: '1996-01-01' },
      expected: {
        overall: 'eligible',
        ageResult: 'meets',
        bandId: 'g',
        limits: { bornOnOrAfter: '1996-01-01', bornOnOrBefore: '2003-01-01' },
        failedRules: [],
        fieldErrors: [],
        fee: feeOf(31, 'G'),
        requiredDocuments: [],
      },
    },
    {
      id: 'c31-60-c',
      note: 'TC-R1-10-60 (c): departmental, C, F, born 1985-06-15 (the OA date 1983-01-01 is not used)',
      values: { ...base, category: 'C', gender: 'F', birth_date: '1985-06-15' },
      expected: {
        overall: 'not_eligible',
        ageResult: 'over_age',
        bandId: 'ct',
        limits: { bornOnOrAfter: '1991-01-01', bornOnOrBefore: '2003-01-01' },
        failedRules: ['age'],
        fieldErrors: [],
        fee: feeOf(31, 'C'),
        requiredDocuments: [],
      },
      legacy: { ageResult: 'over_age' },
      openPoint: 'O16',
    },
    {
      id: 'c31-60-d',
      note: 'TC-R1-10-60 (d): the values of (a) with a key service_group',
      values: {
        ...base,
        category: 'G',
        gender: 'M',
        birth_date: '1990-06-15',
        service_group: 'N',
      },
      expected: {
        ...overAgeG,
        fieldErrors: [{ path: 'values.service_group', code: 'unknown_field' }],
        fee: feeOf(31, 'G'),
        requiredDocuments: [],
      },
    },
  ];
}

/** The exam 32 candidate of TC-R1-10-65: category E is not in the list of exam 32. */
function tc65Candidate(): CandidateSource {
  return {
    id: 'c32-65-e',
    note: 'TC-R1-10-65: category E only in exam 33 (doc 07 §2)',
    values: {
      ...baseValues(32),
      category: 'E',
      gender: 'M',
      domicile_state: '36',
      birth_date: '1999-06-15',
    },
    expected: {
      overall: 'unknown',
      ageResult: 'unknown',
      bandId: null,
      fieldErrors: [{ path: 'values.category', code: 'not_in_list' }],
      // A value that is not in the list is not used: the fee row needs the category (R1-09,
      // as TC-R1-10-89 (b)).
      fee: { code: 'missing_value', params: { fields: ['category'] } },
    },
  };
}

/** The candidates of TC-R1-10-67 (b): departmental, G, M, born 1992-06-15, domicile 36 and 10. */
function tc67Candidates(): CandidateSource[] {
  const values = {
    ...baseValues(33),
    departmental: true,
    category: 'G',
    gender: 'M',
    birth_date: '1992-06-15',
  };
  return [
    {
      id: 'c33-67-b-36',
      note: 'TC-R1-10-67 (b): departmental, West Bengal',
      values: { ...values, domicile_state: '36' },
      expected: {
        overall: 'eligible',
        ageResult: 'meets',
        bandId: 'dept_g_mf',
        limits: { bornOnOrAfter: '1989-01-01', bornOnOrBefore: '2004-01-01' },
        failedRules: [],
        fieldErrors: [],
        fee: feeOf(33, 'G'),
        requiredDocuments: [],
      },
    },
    {
      id: 'c33-67-b-10',
      note: 'TC-R1-10-67 (b): departmental, another state (no age relaxation, doc 07 §8 point 2)',
      values: { ...values, domicile_state: '10' },
      expected: {
        overall: 'not_eligible',
        ageResult: 'over_age',
        bandId: 'g_mf',
        limits: { bornOnOrAfter: '1994-01-01', bornOnOrBefore: '2004-01-01' },
        failedRules: ['age'],
        fieldErrors: [],
        fee: feeOf(33, 'G'),
        requiredDocuments: [],
      },
      legacy: { ageResult: 'over_age' },
      openPoint: 'O2',
    },
  ];
}

/** A candidate of Table 72 or Table 73 in 1 drive. */
function serviceCandidate(drive: ServiceDrive, entry: ServiceCase): CandidateSource {
  if (entry.minService === null || entry.ageAfterService === null) {
    return normalServiceCandidate(drive, entry);
  }
  const [years, months, days] = entry.service;
  const known = entry.minService !== 'unknown';
  const outcomes = [
    { ruleId: 'min_service', outcome: entry.minService },
    { ruleId: 'min_age_after_service', outcome: entry.ageAfterService },
  ];
  const category = String(drive.values.category);
  const candidate: CandidateSource = {
    id: `c${String(drive.exam)}-${entry.id}`,
    note: `Table ${entry.id.slice(0, 2)} case ${entry.id}; legacy: ${entry.legacy}`,
    values: {
      ...baseValues(drive.exam),
      ...drive.values,
      service_years: years,
      service_months: months,
      service_days: days,
      birth_date: entry.birthDate,
    },
    expected: {
      overall: entry.overall,
      ageResult: 'meets',
      bandId: drive.bandId,
      rules: [
        { ruleId: 'age', outcome: 'meets' },
        known
          ? { ruleId: 'min_service', outcome: entry.minService, limits: MIN_SERVICE_LIMITS }
          : { ruleId: 'min_service', outcome: entry.minService },
        entry.ageAfterServiceLimit === undefined
          ? { ruleId: 'min_age_after_service', outcome: entry.ageAfterService }
          : {
              ruleId: 'min_age_after_service',
              outcome: entry.ageAfterService,
              limits: {
                minYears: MIN_AGE_AFTER_SERVICE,
                bornOnOrBefore: entry.ageAfterServiceLimit,
              },
            },
        { ruleId: 'service_group_wb', outcome: 'meets' },
      ],
      failedRules: outcomes
        .filter((rule) => rule.outcome === 'does_not_meet')
        .map((rule) => rule.ruleId),
      unknownRules: outcomes
        .filter((rule) => rule.outcome === 'unknown')
        .map((rule) => rule.ruleId),
      fieldErrors:
        entry.aboveMax === undefined
          ? []
          : [{ path: `values.${entry.aboveMax}`, code: 'above_max' }],
      fee: feeOf(drive.exam, category),
    },
  };
  if (entry.legacyOverall !== undefined) {
    candidate.legacy = { overall: entry.legacyOverall };
    candidate.openPoint = 'O4';
  }
  return candidate;
}

/**
 * A candidate of Table 73 inside the normal band: owner rule O4 "normal band wins" (2026-12-09),
 * the normal band and no service rule.
 */
function normalServiceCandidate(drive: ServiceDrive, entry: ServiceCase): CandidateSource {
  const [years, months, days] = entry.service;
  const candidate: CandidateSource = {
    id: `c${String(drive.exam)}-${entry.id}`,
    note: `Table ${entry.id.slice(0, 2)} case ${entry.id}, inside the normal band ${drive.normalBandId}; legacy: ${entry.legacy}`,
    values: {
      ...baseValues(drive.exam),
      ...drive.values,
      service_years: years,
      service_months: months,
      service_days: days,
      birth_date: entry.birthDate,
    },
    expected: {
      overall: entry.overall,
      ageResult: 'meets',
      bandId: drive.normalBandId,
      rules: [
        { ruleId: 'age', outcome: 'meets' },
        { ruleId: 'service_group_wb', outcome: 'meets' },
      ],
      failedRules: [],
      unknownRules: [],
      fieldErrors: [],
      fee: feeOf(drive.exam, String(drive.values.category)),
    },
  };
  if (entry.legacyOverall !== undefined) {
    candidate.legacy = { overall: entry.legacyOverall };
    candidate.openPoint = 'O4';
  }
  return candidate;
}

/** The candidates of Table 74 of 1 exam. */
function table74Candidates(exam: Exam): CandidateSource[] {
  return TABLE_74.filter((entry) => entry.exam === exam).map((entry) => {
    const candidate: CandidateSource = {
      id: `c${String(exam)}-${entry.id}`,
      note: `Table 74 case ${entry.id}${entry.note === undefined ? '' : `; ${entry.note}`}`,
      values: { ...baseValues(exam), ...entry.values, birth_date: entry.birthDate },
      expected: {
        overall: entry.overall,
        ageResult: entry.ageResult,
        bandId: entry.bandId,
        failedRules: entry.failedRules,
        fieldErrors: entry.fieldErrors,
        fee: feeOf(exam, String(entry.values.category)),
      },
    };
    return candidate;
  });
}

/** The candidates of TC-R1-10-77 of 1 exam. */
function feeCandidates(exam: Exam): CandidateSource[] {
  return FEE_CASES.filter((entry) => entry.exam === exam).map((entry) => {
    const relaxed: Values = !entry.relaxed
      ? {}
      : exam === 32 || exam === 34
        ? { service_group: 'E', service_years: 5, service_months: 0, service_days: 0 }
        : { departmental: true };
    return {
      id: `c${String(exam)}-77-${entry.key}`,
      note: `Table 77, category ${entry.category}, gender ${entry.gender}, domicile ${entry.domicile}${entry.relaxed ? ', relaxed group' : ''}`,
      values: {
        ...baseValues(exam),
        category: entry.category,
        gender: entry.gender,
        domicile_state: entry.domicile,
        birth_date: '1999-06-15',
        ...relaxed,
      },
      expected: {
        overall: 'eligible',
        ageResult: 'meets',
        bandId: entry.bandId,
        failedRules: [],
        fieldErrors: [],
        fee: feeOf(exam, entry.category),
      },
    };
  });
}

/** The cases of Tables 75, 76, 85 and of the open points, in this order (TC-R1-10-75 to -89). */
const TABLE_CASES: readonly AcceptanceCase[] = [
  ...TABLE_75,
  ...TABLE_76,
  ...TABLE_85,
  ...TC_86,
  ...TC_78,
  ...TC_79,
  ...TC_80,
  ...TC_81,
  ...TC_82,
  ...TC_83,
  ...TC_84,
  ...TC_87_A,
  ...TC_89,
];

/** The id of the candidate of a table case: `c<exam>-<id>`. */
export function caseId(entry: AcceptanceCase): string {
  return `c${String(entry.exam)}-${entry.id}`;
}

/**
 * The candidate of a table case: the base values of the exam, then the values of the case, without
 * the keys of `without`. `expected.fee` comes from Table 77 when the case does not give it.
 */
function caseCandidate(entry: AcceptanceCase): CandidateSource {
  const left = new Set(entry.without ?? []);
  const values: Values = Object.fromEntries(
    Object.entries({ ...baseValues(entry.exam), ...entry.values }).filter(
      ([key]) => !left.has(key),
    ),
  );
  const expected: Record<string, unknown> = { ...entry.expected };
  if (!Object.hasOwn(expected, 'fee')) {
    expected.fee = feeOf(entry.exam, String(values.category));
  }
  const candidate: CandidateSource =
    entry.note === undefined
      ? { id: caseId(entry), values, expected }
      : { id: caseId(entry), note: entry.note, values, expected };
  if (entry.openPoint !== undefined) {
    candidate.legacy = entry.legacy ?? null;
    candidate.openPoint = entry.openPoint;
  }
  return candidate;
}

/**
 * A `v1` candidate in `v2` (R1-61 P15): its values get the values of the legacy fields, and its
 * lists of visible and required fields get the new fields that these values show.
 */
function v2Candidate(exam: Exam, candidate: CandidateSource): CandidateSource {
  const values: Values = { ...candidate.values, ...legacyValues(exam, candidate.values) };
  const expected: Record<string, unknown> = { ...candidate.expected };
  for (const key of ['visibleFields', 'requiredFields']) {
    const list = expected[key];
    if (Array.isArray(list)) {
      expected[key] = withLegacyFields(exam, values, list as string[]);
    }
  }
  return { ...candidate, values, expected };
}

/** The `lf-` candidates of a drive (TC-R1-61-72 to -74). */
function legacyCandidates(exam: Exam): CandidateSource[] {
  return LEGACY_CASES.filter((entry) => entry.exams.includes(exam)).map((entry) => {
    const left = new Set(entry.without ?? []);
    const values: Values = Object.fromEntries(
      Object.entries({
        ...baseValues(exam),
        ...LEGACY_PERSON,
        govt_employed: false,
        criminal_case: false,
        ...entry.values,
      }).filter(([key]) => !left.has(key)),
    );
    return {
      id: entry.id,
      note: entry.note,
      values,
      expected: {
        ...LEGACY_EXPECTED,
        failedRules: [...LEGACY_EXPECTED.failedRules],
        fieldErrors: entry.fieldErrors.map((error) => ({ ...error })),
        fee: feeOf(exam, String(LEGACY_PERSON.category)),
      },
    };
  });
}

/**
 * The candidates of a drive, in a fixed order. Version 2 (R1-61 P15): the candidates of version 1
 * with the values of the legacy fields, then the `lf-` candidates.
 */
export function buildCandidates(driveCode: string, version: 1 | 2 = 1): CandidateSource[] {
  const exam = examOf(driveCode);
  const found = buildV1Candidates(exam);
  if (version === 1) {
    return found;
  }
  return [...found.map((candidate) => v2Candidate(exam, candidate)), ...legacyCandidates(exam)];
}

/** The candidates of version 1 of a drive, in a fixed order. */
function buildV1Candidates(exam: Exam): CandidateSource[] {
  const found: CandidateSource[] = [];
  for (const table of P6_TABLES.filter((entry) => entry.exam === exam)) {
    for (const row of table.rows) {
      found.push(...p6Candidates(table, row));
    }
  }
  if (exam === 31) {
    found.push(...tc60Candidates());
  }
  if (exam === 32) {
    found.push(tc65Candidate());
  }
  if (exam === 33) {
    found.push(...tc67Candidates());
  }
  for (const table of P6S_TABLES.filter((entry) => entry.exam === exam)) {
    for (const row of table.rows) {
      found.push(...p6sCandidates(table, row));
    }
  }
  for (const drive of TABLE_72_DRIVES.filter((entry) => entry.exam === exam)) {
    found.push(...TABLE_72.map((entry) => serviceCandidate(drive, entry)));
  }
  for (const drive of TABLE_73_DRIVES.filter((entry) => entry.exam === exam)) {
    found.push(...TABLE_73.map((entry) => serviceCandidate(drive, entry)));
  }
  found.push(...table74Candidates(exam), ...feeCandidates(exam));
  found.push(...TABLE_CASES.filter((entry) => entry.exam === exam).map(caseCandidate));
  return found;
}

/** The text of the candidate file of a drive: `JSON.stringify(file, null, 2) + '\n'`. */
export function candidateFileText(driveCode: string, version: 1 | 2 = 1): string {
  const exam = examOf(driveCode);
  const file = {
    formatVersion: 1,
    driveCode: DRIVE_CODE[exam],
    version,
    gapFields: GAP_FIELDS[exam],
    notConfigured: notConfiguredOf(exam),
    candidates: buildCandidates(driveCode, version),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}
