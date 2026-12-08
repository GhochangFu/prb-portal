import type { Exam } from './base.js';

/** The expected fee of a candidate: the row and the total of each channel, in paise. */
export interface FeeRowTotals {
  rowId: string;
  online: number;
  esahaj: number;
}

export interface FeeTableRow extends FeeRowTotals {
  exam: Exam;
  categories: readonly string[];
  applicationFee: number;
  processingCharge: number;
}

/** Table 77 of the test-case file (doc 07 §2, §7, §7.1), typed by hand. */
export const TABLE_77: readonly FeeTableRow[] = [
  {
    exam: 31,
    categories: ['G', 'A', 'B'],
    rowId: 'fee_full',
    applicationFee: 25000,
    processingCharge: 2000,
    online: 27000,
    esahaj: 29300,
  },
  {
    exam: 31,
    categories: ['C', 'T'],
    rowId: 'fee_sc_st',
    applicationFee: 0,
    processingCharge: 2000,
    online: 2000,
    esahaj: 4300,
  },
  {
    exam: 32,
    categories: ['G', 'A', 'B'],
    rowId: 'fee_full',
    applicationFee: 15000,
    processingCharge: 2000,
    online: 17000,
    esahaj: 19300,
  },
  {
    exam: 32,
    categories: ['C', 'T'],
    rowId: 'fee_sc_st',
    applicationFee: 0,
    processingCharge: 2000,
    online: 2000,
    esahaj: 4300,
  },
  {
    exam: 33,
    categories: ['G', 'A', 'B'],
    rowId: 'fee_full',
    applicationFee: 25000,
    processingCharge: 2000,
    online: 27000,
    esahaj: 29300,
  },
  {
    exam: 33,
    categories: ['C', 'T'],
    rowId: 'fee_sc_st',
    applicationFee: 0,
    processingCharge: 2000,
    online: 2000,
    esahaj: 4300,
  },
  {
    exam: 34,
    categories: ['G', 'A', 'B'],
    rowId: 'fee_full',
    applicationFee: 15000,
    processingCharge: 2000,
    online: 17000,
    esahaj: 19300,
  },
  {
    exam: 34,
    categories: ['C', 'T'],
    rowId: 'fee_sc_st',
    applicationFee: 0,
    processingCharge: 2000,
    online: 2000,
    esahaj: 4300,
  },
];

/**
 * The fee of the categories O and E. Table 77 does not list them (TC-R1-10-78, open point O5).
 * Doc 07 §7 gives the online fee "G/A/B/O/E": Rs. 270 (exams 31, 33) and Rs. 170 (exams 32, 34),
 * the full fee; the e-Sahaj kiosk adds Rs. 23. Typed by hand.
 */
export const FEE_O_E: Readonly<Record<Exam, FeeRowTotals>> = {
  31: { rowId: 'fee_full', online: 27000, esahaj: 29300 },
  32: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
  33: { rowId: 'fee_full', online: 27000, esahaj: 29300 },
  34: { rowId: 'fee_full', online: 17000, esahaj: 19300 },
};

/** The expected fee of a category in an exam (a new object for each call). */
export function feeOf(exam: Exam, category: string): FeeRowTotals {
  if (category === 'O' || category === 'E') {
    return { ...FEE_O_E[exam] };
  }
  const row = TABLE_77.find((entry) => entry.exam === exam && entry.categories.includes(category));
  if (row === undefined) {
    throw new Error(`no fee row for exam ${String(exam)}, category ${category}`);
  }
  return { rowId: row.rowId, online: row.online, esahaj: row.esahaj };
}

/**
 * The candidates of TC-R1-10-77 for each drive: 1 for each category of Table 77 (G with domicile 10
 * and 36; the others with 36), and 1 more G candidate with gender T and the relaxed group of the
 * drive. Born 1999-06-15 (in the band of each candidate). `bandId`: the band of the test-case table
 * "Age bands" for the values.
 */
export interface FeeCase {
  key: string;
  exam: Exam;
  category: string;
  gender: string;
  domicile: string;
  /** Exams 32, 34: `service_group` `E` with service 5/0/0; exams 31, 33: `departmental` true. */
  relaxed: boolean;
  bandId: string;
}

function casesOf(exam: Exam, bands: Record<string, string>): FeeCase[] {
  const plain = (key: string, category: string, domicile: string): FeeCase => ({
    key,
    exam,
    category,
    gender: 'M',
    domicile,
    relaxed: false,
    bandId: bands[category] ?? '',
  });
  return [
    plain('g-36', 'G', '36'),
    plain('g-10', 'G', '10'),
    plain('a', 'A', '36'),
    plain('b', 'B', '36'),
    plain('c', 'C', '36'),
    plain('t', 'T', '36'),
    {
      key: 'g-relaxed',
      exam,
      category: 'G',
      gender: 'T',
      domicile: '36',
      relaxed: true,
      bandId: bands.relaxed ?? '',
    },
  ];
}

export const FEE_CASES: readonly FeeCase[] = [
  ...casesOf(31, { G: 'g', A: 'abo', B: 'abo', C: 'ct', T: 'ct', relaxed: 'g' }),
  ...casesOf(32, { G: 'g_mf', A: 'abo', B: 'abo', C: 'ct', T: 'ct', relaxed: 'ex' }),
  ...casesOf(33, {
    G: 'g_mf',
    A: 'abo_mf',
    B: 'abo_mf',
    C: 'ct_mf',
    T: 'ct_mf',
    relaxed: 'dept_g_t',
  }),
  ...casesOf(34, {
    G: 'g_mf',
    A: 'abo_mf',
    B: 'abo_mf',
    C: 'ct_mf',
    T: 'ct_mf',
    relaxed: 'ex',
  }),
];
