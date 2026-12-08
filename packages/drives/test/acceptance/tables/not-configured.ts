import type { Exam } from './base.js';

/** An entry of `notConfigured` of a candidate file: a legacy rule that R1-09 cannot express. */
export interface NotConfiguredSource {
  id: string;
  source: string;
  openPoint: string;
  note: string;
}

/**
 * The legacy rules of doc 07 §6 that the parts of R1-09 cannot express (test-case file, Table 85,
 * "Not configured"; item plan, "The 4 acceptance configurations"), typed by hand. Each has the open
 * point O19.
 */
const ENTRIES: readonly (NotConfiguredSource & { exams: readonly Exam[] })[] = [
  {
    id: 'msp_from_year_min',
    exams: [32, 34],
    source: 'doc 07 §6 (sports quota, MSP)',
    openPoint: 'O19',
    note: 'MSP: the from-year is the birth year + 7 or later. It needs a part that compares a value with the year of a date field.',
  },
  {
    id: 'class_x_year_min',
    exams: [31, 32, 33, 34],
    source: 'doc 07 §6 (Class X)',
    openPoint: 'O19',
    note: 'Class X: the year is the birth year or later. It needs a part that compares a value with the year of a date field.',
  },
  {
    id: 'previous_attempt_year',
    exams: [31, 33],
    source: 'doc 07 §6 (previous departmental attempts)',
    openPoint: 'O19',
    note: 'Previous attempts: the year is the graduation year or later, and before the current year. The form has no field for the year of an attempt.',
  },
  {
    id: 'srw_language',
    exams: [31, 32, 33, 34],
    source: 'doc 07 §6 (speak/read/write language)',
    openPoint: 'O19',
    note: 'The speak/read/write language list by district, state and exam (MST_SRWLanguage). It needs the masters of R1-12.',
  },
];

/** The `notConfigured` entries of a drive, in a fixed order (a new list for each call). */
export function notConfiguredOf(exam: Exam): NotConfiguredSource[] {
  return ENTRIES.filter((entry) => entry.exams.includes(exam)).map(
    ({ id, source, openPoint, note }) => ({ id, source, openPoint, note }),
  );
}
