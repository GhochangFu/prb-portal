import type { Exam, Values } from './base.js';

/**
 * A row of an acceptance table of the patterns P6 and P6S. `a` is the born-on-or-after limit and
 * `b` the born-on-or-before limit of the band (both included, doc 07 §3).
 */
export interface BandRow {
  row: string;
  category: string;
  gender: string;
  domicile: string;
  /** Only in Table 70 (`H` or `V`). */
  serviceGroup?: string;
  band: string;
  a: string;
  b: string;
  /**
   * P6S only: the normal band of the category and gender (the band of service group N). Owner
   * rule O4 "normal band wins" (2026-12-09): a birth date inside it meets the age check with that
   * band, and the service rules do not apply.
   */
  normal?: { band: string; a: string; b: string };
}

/** An acceptance table: the drive, the values that all its rows share, and its rows. */
export interface BandTable {
  table: number;
  exam: Exam;
  /** The values of the table that replace the base values (for example `service_group` `E`). */
  values: Values;
  /** The open point of each candidate of the table (with `legacy` `{ ageResult }`, C7). */
  openPoint?: string;
  rows: readonly BandRow[];
}

/** A table row: row, category, gender, domicile, band, A, B (and the service group of Table 70). */
export function row(
  id: string,
  category: string,
  gender: string,
  domicile: string,
  band: string,
  a: string,
  b: string,
  serviceGroup?: string,
): BandRow {
  const entry: BandRow = { row: id, category, gender, domicile, band, a, b };
  if (serviceGroup !== undefined) {
    entry.serviceGroup = serviceGroup;
  }
  return entry;
}

/** The row with the normal band of its category and gender (P6S, typed by hand). */
export function withNormal(entry: BandRow, band: string, a: string, b: string): BandRow {
  return { ...entry, normal: { band, a, b } };
}

const SERVICE_E_5: Values = {
  service_group: 'E',
  service_years: 5,
  service_months: 0,
  service_days: 0,
};

/** The P6 tables of the test-case file (Tables 59, 61, 62, 65 to 69), typed by hand. */
export const P6_TABLES: readonly BandTable[] = [
  {
    table: 59,
    exam: 31,
    values: {},
    rows: [
      row('59-01', 'G', 'M', '36', 'g', '1996-01-01', '2003-01-01'),
      row('59-02', 'G', 'F', '10', 'g', '1996-01-01', '2003-01-01'),
      row('59-03', 'G', 'T', '36', 'g', '1996-01-01', '2003-01-01'),
      row('59-04', 'A', 'M', '36', 'abo', '1993-01-01', '2003-01-01'),
      row('59-05', 'B', 'F', '36', 'abo', '1993-01-01', '2003-01-01'),
      row('59-06', 'O', 'T', '36', 'abo', '1993-01-01', '2003-01-01'),
      row('59-07', 'C', 'M', '36', 'ct', '1991-01-01', '2003-01-01'),
      row('59-08', 'T', 'F', '36', 'ct', '1991-01-01', '2003-01-01'),
      row('59-09', 'C', 'T', '36', 'ct', '1991-01-01', '2003-01-01'),
    ],
  },
  {
    table: 61,
    exam: 32,
    values: { service_group: 'N' },
    rows: [
      row('61-01', 'G', 'M', '36', 'g_mf', '1994-01-01', '2006-01-01'),
      row('61-02', 'G', 'F', '10', 'g_mf', '1994-01-01', '2006-01-01'),
      row('61-03', 'G', 'T', '36', 'g_t', '1991-01-01', '2006-01-01'),
      row('61-04', 'G', 'T', '10', 'g_t', '1991-01-01', '2006-01-01'),
      row('61-05', 'A', 'M', '36', 'abo', '1991-01-01', '2006-01-01'),
      row('61-06', 'B', 'F', '36', 'abo', '1991-01-01', '2006-01-01'),
      row('61-07', 'O', 'T', '36', 'abo', '1991-01-01', '2006-01-01'),
      row('61-08', 'C', 'M', '36', 'ct', '1989-01-01', '2006-01-01'),
      row('61-09', 'T', 'F', '36', 'ct', '1989-01-01', '2006-01-01'),
      row('61-10', 'C', 'T', '36', 'ct', '1989-01-01', '2006-01-01'),
    ],
  },
  {
    table: 62,
    exam: 32,
    values: SERVICE_E_5,
    rows: [
      row('62-01', 'G', 'M', '36', 'ex', '1984-01-01', '2006-01-01'),
      row('62-02', 'G', 'F', '10', 'ex', '1984-01-01', '2006-01-01'),
      row('62-03', 'A', 'T', '36', 'ex', '1984-01-01', '2006-01-01'),
      row('62-04', 'C', 'M', '36', 'ex', '1984-01-01', '2006-01-01'),
    ],
  },
  {
    table: 65,
    exam: 33,
    values: { departmental: false },
    rows: [
      row('65-01', 'G', 'M', '36', 'g_mf', '1994-01-01', '2004-01-01'),
      row('65-02', 'E', 'F', '36', 'g_mf', '1994-01-01', '2004-01-01'),
      row('65-03', 'G', 'F', '10', 'g_mf', '1994-01-01', '2004-01-01'),
      row('65-04', 'G', 'T', '36', 'g_t', '1991-01-01', '2004-01-01'),
      row('65-05', 'E', 'T', '36', 'g_t', '1991-01-01', '2004-01-01'),
      row('65-06', 'A', 'M', '36', 'abo_mf', '1991-01-01', '2004-01-01'),
      row('65-07', 'B', 'F', '36', 'abo_mf', '1991-01-01', '2004-01-01'),
      row('65-08', 'O', 'T', '36', 'abo_t', '1988-01-01', '2004-01-01'),
      row('65-09', 'C', 'M', '36', 'ct_mf', '1989-01-01', '2004-01-01'),
      row('65-10', 'T', 'F', '36', 'ct_mf', '1989-01-01', '2004-01-01'),
      row('65-11', 'C', 'T', '36', 'ct_t', '1986-01-01', '2004-01-01'),
    ],
  },
  {
    table: 66,
    exam: 33,
    values: { departmental: true },
    rows: [
      row('66-01', 'G', 'M', '36', 'dept_g_mf', '1989-01-01', '2004-01-01'),
      row('66-02', 'E', 'F', '36', 'dept_g_mf', '1989-01-01', '2004-01-01'),
      row('66-03', 'G', 'T', '36', 'dept_g_t', '1986-01-01', '2004-01-01'),
      row('66-04', 'A', 'M', '36', 'dept_abo', '1986-01-01', '2004-01-01'),
      row('66-05', 'O', 'T', '36', 'dept_abo', '1986-01-01', '2004-01-01'),
      row('66-06', 'C', 'F', '36', 'dept_ct', '1984-01-01', '2004-01-01'),
      row('66-07', 'T', 'T', '36', 'dept_ct', '1984-01-01', '2004-01-01'),
    ],
  },
  {
    table: 67,
    exam: 33,
    values: { departmental: true },
    openPoint: 'O2',
    rows: [
      row('67-01', 'G', 'M', '10', 'g_mf', '1994-01-01', '2004-01-01'),
      row('67-02', 'G', 'T', '10', 'g_t', '1991-01-01', '2004-01-01'),
    ],
  },
  {
    table: 68,
    exam: 34,
    values: { service_group: 'N' },
    rows: [
      row('68-01', 'G', 'M', '36', 'g_mf', '1994-01-01', '2006-01-01'),
      row('68-02', 'G', 'F', '10', 'g_mf', '1994-01-01', '2006-01-01'),
      row('68-03', 'G', 'T', '36', 'g_t', '1991-01-01', '2006-01-01'),
      row('68-04', 'A', 'M', '36', 'abo_mf', '1991-01-01', '2006-01-01'),
      row('68-05', 'B', 'F', '36', 'abo_mf', '1991-01-01', '2006-01-01'),
      row('68-06', 'O', 'T', '36', 'abo_t', '1988-01-01', '2006-01-01'),
      row('68-07', 'C', 'M', '36', 'ct_mf', '1989-01-01', '2006-01-01'),
      row('68-08', 'T', 'F', '36', 'ct_mf', '1989-01-01', '2006-01-01'),
      row('68-09', 'T', 'T', '36', 'ct_t', '1986-01-01', '2006-01-01'),
    ],
  },
  {
    table: 69,
    exam: 34,
    values: SERVICE_E_5,
    rows: [
      row('69-01', 'G', 'M', '36', 'ex', '1984-01-01', '2006-01-01'),
      row('69-02', 'G', 'F', '10', 'ex', '1984-01-01', '2006-01-01'),
      row('69-03', 'B', 'T', '36', 'ex', '1984-01-01', '2006-01-01'),
      row('69-04', 'C', 'F', '36', 'ex', '1984-01-01', '2006-01-01'),
    ],
  },
];
