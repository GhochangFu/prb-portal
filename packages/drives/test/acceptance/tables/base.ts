/**
 * The base values of a test candidate and the facts of the 4 acceptance drives, typed by hand from
 * the item plan ("The 4 acceptance configurations": "Base values of a test candidate", `gapFields`)
 * and the test-case file. A table row or a test case replaces a value.
 */

export type Exam = 31 | 32 | 33 | 34;
export type Values = Record<string, string | number | boolean>;

export const EXAMS: readonly Exam[] = [31, 32, 33, 34];

/** The drive code of each exam (test-case file, "Acceptance configuration"). */
export const DRIVE_CODE: Readonly<Record<Exam, string>> = {
  31: 'kp_si_2023',
  32: 'kp_cons_2024',
  33: 'wbp_si_2024',
  34: 'wbp_cons_2024',
};

/** The exam of a drive code. */
export function examOf(driveCode: string): Exam {
  const exam = EXAMS.find((entry) => DRIVE_CODE[entry] === driveCode);
  if (exam === undefined) {
    throw new Error(`no acceptance drive ${driveCode}`);
  }
  return exam;
}

/** The fields of the gap check of each drive. */
export const GAP_FIELDS: Readonly<Record<Exam, readonly string[]>> = {
  31: ['category', 'gender', 'domicile_state', 'departmental'],
  32: ['category', 'gender', 'domicile_state', 'service_group'],
  33: ['category', 'gender', 'domicile_state', 'departmental'],
  34: ['category', 'gender', 'domicile_state', 'service_group'],
};

const BASE_31: Values = {
  ews: false,
  departmental: false,
  previous_attempts: 0,
  post_option: 'UB',
  paper_language: 'BN',
  class_x_year: 2015,
  hs_year: 2017,
  graduation_year: 2020,
};

const BASE_32: Values = {
  ews: false,
  service_group: 'N',
  service_years: 0,
  service_months: 0,
  service_days: 0,
  nco: false,
  msp: false,
  class_x_year: 2015,
  hs_passed: true,
  hs_year: 2017,
};

/** The base values of an exam (a new object for each call). */
export function baseValues(exam: Exam): Values {
  switch (exam) {
    case 31:
      return { ...BASE_31 };
    case 33:
      return { ...BASE_31, tg_declaration: true };
    case 32:
      return { ...BASE_32 };
    case 34:
      return { ...BASE_32, tg_declaration: true };
  }
}
