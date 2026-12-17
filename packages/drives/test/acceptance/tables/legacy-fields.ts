/**
 * The legacy fields of the `v2` files of the 3 drives of 2024 (R1-61 Task 6, P15), typed by hand
 * from the test-case file (TC-R1-61-72 to -74, -76). The `v2` candidate set is the `v1` set with
 * the values of `legacyValues`, plus the `lf-` candidates of `LEGACY_CASES`.
 */
import type { Exam, Values } from './base.js';

/** The exams of the 2 constable drives: they have the MSP and NCO fields. */
const CONSTABLE_EXAMS: readonly Exam[] = [32, 34];

/** The exams with a `v2` file. */
export const V2_EXAMS: readonly Exam[] = [32, 33, 34];

/** The values that a `v1` candidate gets in `v2` (TC-R1-61-76). */
export function legacyValues(exam: Exam, values: Values): Values {
  const added: Values = { govt_employed: false, criminal_case: false };
  if (CONSTABLE_EXAMS.includes(exam) && values.msp === true) {
    added.msp_area = 'national';
    added.msp_discipline = 'kabaddi';
  }
  if (CONSTABLE_EXAMS.includes(exam) && values.nco === true) {
    added.nco_registration_no = 'REG123';
  }
  return added;
}

/**
 * A list of visible or required fields of a `v1` candidate with the new fields that its `v2`
 * values show (each new field is required): `govt_employed` and `criminal_case` after `ews`; the
 * MSP fields after `msp_to` and the NCO number after `nco` when they are shown.
 */
export function withLegacyFields(exam: Exam, values: Values, list: readonly string[]): string[] {
  const result: string[] = [];
  for (const id of list) {
    result.push(id);
    if (id === 'ews') {
      result.push('govt_employed');
      if (values.govt_employed === true) {
        result.push('govt_organisation');
      }
      result.push('criminal_case');
    }
    if (CONSTABLE_EXAMS.includes(exam) && id === 'msp_to') {
      result.push('msp_area', 'msp_discipline');
    }
    if (CONSTABLE_EXAMS.includes(exam) && id === 'nco' && values.nco === true) {
      result.push('nco_registration_no');
    }
  }
  return result;
}

/** A field error of an `lf-` candidate. */
export interface LegacyFieldError {
  path: string;
  code: string;
  params?: Record<string, unknown>;
}

/** A candidate for an error of a new field. */
export interface LegacyCase {
  id: string;
  exams: readonly Exam[];
  note: string;
  /** The values that replace the base values. */
  values: Values;
  /** The keys that the candidate leaves out. */
  without?: readonly string[];
  fieldErrors: readonly LegacyFieldError[];
}

/** The candidates of TC-R1-61-72 to -74, in this order (the MSP and NCO ones only for 32, 34). */
export const LEGACY_CASES: readonly LegacyCase[] = [
  {
    id: 'lf-msp-01',
    exams: CONSTABLE_EXAMS,
    note: 'TC-R1-61-72 (a): msp Yes, no area, no discipline',
    values: { msp: true, msp_from: '2021-01-01', msp_to: '2024-01-01' },
    fieldErrors: [
      { path: 'values.msp_area', code: 'required' },
      { path: 'values.msp_discipline', code: 'required' },
    ],
  },
  {
    id: 'lf-msp-02',
    exams: CONSTABLE_EXAMS,
    note: 'TC-R1-61-72 (d): msp Yes, the area chess is not in the list',
    values: {
      msp: true,
      msp_from: '2021-01-01',
      msp_to: '2024-01-01',
      msp_area: 'chess',
      msp_discipline: 'kabaddi',
    },
    fieldErrors: [{ path: 'values.msp_area', code: 'not_in_list' }],
  },
  {
    id: 'lf-nco-01',
    exams: CONSTABLE_EXAMS,
    note: 'TC-R1-61-73: nco Yes, a number of 31 characters',
    values: { nco: true, nco_registration_no: 'A'.repeat(31) },
    fieldErrors: [{ path: 'values.nco_registration_no', code: 'too_long', params: { max: 30 } }],
  },
  {
    id: 'lf-nco-02',
    exams: CONSTABLE_EXAMS,
    note: 'TC-R1-61-73: nco Yes, no number',
    values: { nco: true },
    fieldErrors: [{ path: 'values.nco_registration_no', code: 'required' }],
  },
  {
    id: 'lf-gov-01',
    exams: V2_EXAMS,
    note: 'TC-R1-61-74 (b): govt_employed Yes, an organisation of 201 characters',
    values: { govt_employed: true, govt_organisation: 'অ'.repeat(201) },
    fieldErrors: [{ path: 'values.govt_organisation', code: 'too_long', params: { max: 200 } }],
  },
  {
    id: 'lf-gov-02',
    exams: V2_EXAMS,
    note: 'TC-R1-61-74 (c): no govt_employed',
    values: {},
    without: ['govt_employed'],
    fieldErrors: [{ path: 'values.govt_employed', code: 'required' }],
  },
  {
    id: 'lf-cri-01',
    exams: V2_EXAMS,
    note: 'TC-R1-61-74 (d): no criminal_case',
    values: {},
    without: ['criminal_case'],
    fieldErrors: [{ path: 'values.criminal_case', code: 'required' }],
  },
  {
    id: 'lf-cri-02',
    exams: V2_EXAMS,
    note: "TC-R1-61-74 (e): criminal_case 'yes' is not a yes/no value",
    values: { criminal_case: 'yes' },
    fieldErrors: [{ path: 'values.criminal_case', code: 'wrong_type' }],
  },
];

/**
 * The person of each `lf-` candidate: category G, gender M, West Bengal, born 1999-06-15 (an
 * eligible candidate of the band `g_mf` in each of the 3 drives, as TC-R1-10-86).
 */
export const LEGACY_PERSON: Values = {
  category: 'G',
  gender: 'M',
  domicile_state: '36',
  birth_date: '1999-06-15',
};

/** The expected result of each `lf-` candidate apart from its field errors and fee. */
export const LEGACY_EXPECTED = {
  overall: 'eligible',
  ageResult: 'meets',
  bandId: 'g_mf',
  failedRules: [] as string[],
};
