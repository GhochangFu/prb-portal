// The seat matrix fixtures of R1-11 for the tests of `@prb/drive-config`, `apps/api` and the
// console e2e. A second copy of the values of `packages/drives/test/support/seat-matrix.ts`
// (planner decision P6). The seat numbers are made up.
import type { SeatMatrixView } from '../publish/seat-matrix-view.js';
import type { JsonObject } from './versions.js';

/** The drive of the seat matrix fixtures. */
export const SEAT_DRIVE = 'kp_si_2023';

/** The 2 root posts of SM1. */
function sm1Posts(): JsonObject[] {
  return [
    { code: 'si', names: { en: 'Sub-Inspector', bn: 'সাব-ইন্সপেক্টর' }, total: 100 },
    { code: 'lsi', names: { en: 'Lady Sub-Inspector', bn: 'লেডি সাব-ইন্সপেক্টর' }, total: 20 },
  ];
}

/** The 6 horizontal kinds of SM1, in this order. */
function sm1Kinds(): JsonObject[] {
  return [
    { code: 'exsm', names: { en: 'Ex-servicemen', bn: 'প্রাক্তন সৈনিক' } },
    { code: 'cv', names: { en: 'Civic volunteer', bn: 'সিভিক ভলান্টিয়ার' } },
    { code: 'hg_nvf', names: { en: 'Home guard / NVF', bn: 'হোমগার্ড / এনভিএফ' } },
    { code: 'msp', names: { en: 'MSP', bn: 'এমএসপি' } },
    { code: 'sports', names: { en: 'Sports', bn: 'খেলোয়াড়' } },
    { code: 'others', names: { en: 'Others', bn: 'অন্যান্য' } },
  ];
}

/** The seat matrix of SM1: 6 horizontal kinds and the cells of `si` and `lsi`. */
function sm1Matrix(): JsonObject {
  return {
    horizontalKinds: sm1Kinds(),
    posts: [
      {
        post: 'si',
        vertical: {
          UR: { seats: 40, horizontal: { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 } },
          SC: { seats: 22, horizontal: { exsm: 1, cv: 2 } },
          ST: { seats: 6 },
          'OBC-A': { seats: 10, horizontal: { msp: 1 } },
          'OBC-B': { seats: 7 },
          EWS: { seats: 15, horizontal: { others: 1 } },
        },
      },
      {
        post: 'lsi',
        vertical: {
          UR: { seats: 8, horizontal: { cv: 1 }, byGender: { F: 8 } },
          SC: { seats: 4, byGender: { F: 4 } },
          ST: { seats: 1, byGender: { F: 1 } },
          'OBC-A': { seats: 2, byGender: { F: 2 } },
          'OBC-B': { seats: 2, byGender: { F: 2 } },
          EWS: { seats: 3, byGender: { F: 3 } },
        },
      },
    ],
  };
}

/** The seat matrix of SO1 (R1-89): SM1 with 1 cell `OBC` in place of `OBC-A` and `OBC-B`. */
function so1Matrix(): JsonObject {
  return {
    horizontalKinds: sm1Kinds(),
    posts: [
      {
        post: 'si',
        vertical: {
          UR: { seats: 40, horizontal: { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 } },
          SC: { seats: 22, horizontal: { exsm: 1, cv: 2 } },
          ST: { seats: 6 },
          OBC: { seats: 17, horizontal: { msp: 1 } },
          EWS: { seats: 15, horizontal: { others: 1 } },
        },
      },
      {
        post: 'lsi',
        vertical: {
          UR: { seats: 8, horizontal: { cv: 1 }, byGender: { F: 8 } },
          SC: { seats: 4, byGender: { F: 4 } },
          ST: { seats: 1, byGender: { F: 1 } },
          OBC: { seats: 4, byGender: { F: 4 } },
          EWS: { seats: 3, byGender: { F: 3 } },
        },
      },
    ],
  };
}

/**
 * Adds the `posts` and the `seatMatrix` of SO1 (the single OBC form, R1-89) to a configuration,
 * and gives the field `category` the options G, O, C, T: a single-form drive has the option O and
 * no option A or B (owner answer Q4 of #118).
 */
export function seatSingleObcEdit(config: JsonObject): void {
  config.posts = sm1Posts();
  config.seatMatrix = so1Matrix();
  categoryPickListEdit(['G', 'O', 'C', 'T'])(config);
}

/**
 * The candidate file of `kp_si_2023` for a single-form copy: each candidate with the category `A`
 * or `B` gets `O`. The 3 codes have the same age band and fee row in the committed rules, so each
 * expected value stays true.
 */
export function singleObcCandidatesEdit(file: JsonObject): void {
  for (const candidate of file.candidates as { values: Record<string, unknown> }[]) {
    if (candidate.values.category === 'A' || candidate.values.category === 'B') {
      candidate.values.category = 'O';
    }
  }
}

/** The options A and B of the committed `kp_si_2023` file, after an edit removes them. */
const PAST_OBC_OPTIONS: readonly JsonObject[] = [
  { code: 'A', label: { en: 'OBC-A', bn: 'ওবিসি-এ' } },
  { code: 'B', label: { en: 'OBC-B', bn: 'ওবিসি-বি' } },
];

/** SO1 with the key `OBC-A` `{ seats: 10 }` in the `si` entry (TC-R1-89-03 (a)): the 2 forms. */
export function seatMixedObcEdit(config: JsonObject): void {
  seatSingleObcEdit(config);
  const posts = (config.seatMatrix as { posts: { vertical: Record<string, JsonObject> }[] }).posts;
  const vertical = posts[0]?.vertical;
  if (vertical === undefined) {
    throw new Error('the seat matrix has no si entry');
  }
  vertical['OBC-A'] = { seats: 10 };
}

/**
 * A change that gives the field `category` the committed options with these codes, in this order
 * (R1-89; also `A` or `B` after an edit removed them). A code that is removed is also removed
 * from the `values` of each age band and each fee row that reads `category`; a band or a row with
 * no value left is removed. So the only error of the file comes from the seat matrix.
 */
export function categoryPickListEdit(codes: readonly string[]): (config: JsonObject) => void {
  return (config) => {
    const rules = config.rules as JsonObject;
    const form = rules.form as JsonObject;
    const field = (form.fields as JsonObject[]).find((entry) => entry.id === 'category');
    if (field === undefined) {
      throw new Error('no field category');
    }
    const options = [...(field.options as JsonObject[]), ...PAST_OBC_OPTIONS];
    field.options = codes.map((code) => {
      const option = options.find((entry) => entry.code === code);
      if (option === undefined) {
        throw new Error(`no option ${code}`);
      }
      return option;
    });
    const kept = new Set<unknown>(codes);
    const keep = (entry: JsonObject): boolean => {
      const when = entry.when as JsonObject | undefined;
      if (when?.field !== 'category' || !Array.isArray(when.values)) {
        return true;
      }
      when.values = (when.values as unknown[]).filter((code) => kept.has(code));
      return (when.values as unknown[]).length > 0;
    };
    const age = rules.age as JsonObject;
    age.bands = (age.bands as JsonObject[]).filter(keep);
    const fee = rules.fee as JsonObject;
    fee.rows = (fee.rows as JsonObject[]).filter(keep);
  };
}

/** Adds the `posts` and the `seatMatrix` of SM1 to a configuration. */
export function seatMatrixEdit(config: JsonObject): void {
  config.posts = sm1Posts();
  config.seatMatrix = sm1Matrix();
}

/** Adds only the `posts` of SM1 (SP1). */
export function postsOnlyEdit(config: JsonObject): void {
  config.posts = sm1Posts();
}

/** SM1 with `si` UR `seats` 39 and SC `seats` 23 (the sum stays 100): the content of SM3. */
export function seatMatrixThirdEdit(config: JsonObject): void {
  seatMatrixEdit(config);
  const posts = (config.seatMatrix as { posts: { vertical: Record<string, JsonObject> }[] }).posts;
  const vertical = posts[0]?.vertical;
  if (vertical?.UR === undefined || vertical.SC === undefined) {
    throw new Error('the seat matrix has no si entry');
  }
  vertical.UR.seats = 39;
  vertical.SC.seats = 23;
}

/** The `seatMatrix` of the runner report of SM1 (TC-R1-11-25), in the key order of the report. */
export const SM1_REPORT = {
  posts: [
    {
      post: 'si',
      total: 100,
      vertical: { UR: 40, SC: 22, ST: 6, 'OBC-A': 10, 'OBC-B': 7, EWS: 15 },
      horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
      byGender: null,
    },
    {
      post: 'lsi',
      total: 20,
      vertical: { UR: 8, SC: 4, ST: 1, 'OBC-A': 2, 'OBC-B': 2, EWS: 3 },
      horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
      byGender: { M: 0, F: 20, T: 0 },
    },
  ],
  totals: {
    total: 120,
    vertical: { UR: 48, SC: 26, ST: 7, 'OBC-A': 12, 'OBC-B': 9, EWS: 18 },
    horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
  },
} as const;

/** The codes of the 6 horizontal kinds of SM1, in file order. */
const SM1_KINDS = ['exsm', 'cv', 'hg_nvf', 'msp', 'sports', 'others'] as const;

/** 1 cell of the view of SM1: each of the 6 kinds is an own key (0 when the file has none). */
function sm1Cell(
  seats: number,
  horizontal: Partial<Record<(typeof SM1_KINDS)[number], number>>,
  byGender: { M: number; F: number; T: number } | null,
) {
  return {
    seats,
    horizontal: Object.fromEntries(SM1_KINDS.map((kind) => [kind, horizontal[kind] ?? 0])),
    byGender,
  };
}

/** A gender split of `lsi`: only female seats. */
function female(seats: number) {
  return { M: 0, F: seats, T: 0 };
}

/**
 * The `seatMatrixView` of SM1 (TC-R1-11-31): `SM1_REPORT` with the kinds, and in each post entry
 * its names and its 6 cells (lead answer Q4).
 */
export const SM1_VIEW: SeatMatrixView = {
  horizontalKinds: [
    { code: 'exsm', names: { en: 'Ex-servicemen', bn: 'প্রাক্তন সৈনিক' } },
    { code: 'cv', names: { en: 'Civic volunteer', bn: 'সিভিক ভলান্টিয়ার' } },
    { code: 'hg_nvf', names: { en: 'Home guard / NVF', bn: 'হোমগার্ড / এনভিএফ' } },
    { code: 'msp', names: { en: 'MSP', bn: 'এমএসপি' } },
    { code: 'sports', names: { en: 'Sports', bn: 'খেলোয়াড়' } },
    { code: 'others', names: { en: 'Others', bn: 'অন্যান্য' } },
  ],
  posts: [
    {
      ...SM1_REPORT.posts[0],
      names: { en: 'Sub-Inspector', bn: 'সাব-ইন্সপেক্টর' },
      cells: {
        UR: sm1Cell(40, { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 }, null),
        SC: sm1Cell(22, { exsm: 1, cv: 2 }, null),
        ST: sm1Cell(6, {}, null),
        'OBC-A': sm1Cell(10, { msp: 1 }, null),
        'OBC-B': sm1Cell(7, {}, null),
        EWS: sm1Cell(15, { others: 1 }, null),
      },
    },
    {
      ...SM1_REPORT.posts[1],
      names: { en: 'Lady Sub-Inspector', bn: 'লেডি সাব-ইন্সপেক্টর' },
      cells: {
        UR: sm1Cell(8, { cv: 1 }, female(8)),
        SC: sm1Cell(4, {}, female(4)),
        ST: sm1Cell(1, {}, female(1)),
        'OBC-A': sm1Cell(2, {}, female(2)),
        'OBC-B': sm1Cell(2, {}, female(2)),
        EWS: sm1Cell(3, {}, female(3)),
      },
    },
  ],
  totals: SM1_REPORT.totals,
};

/** The `seatMatrix` of the runner report of SO1 (TC-R1-89-02), in the key order of the report. */
export const SO1_REPORT = {
  posts: [
    {
      post: 'si',
      total: 100,
      vertical: { UR: 40, SC: 22, ST: 6, OBC: 17, EWS: 15 },
      horizontal: { exsm: 3, cv: 6, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
      byGender: null,
    },
    {
      post: 'lsi',
      total: 20,
      vertical: { UR: 8, SC: 4, ST: 1, OBC: 4, EWS: 3 },
      horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
      byGender: { M: 0, F: 20, T: 0 },
    },
  ],
  totals: {
    total: 120,
    vertical: { UR: 48, SC: 26, ST: 7, OBC: 21, EWS: 18 },
    horizontal: { exsm: 3, cv: 7, hg_nvf: 2, msp: 1, sports: 1, others: 1 },
  },
} as const;

/** The `seatMatrixView` of SO1 (TC-R1-89-21): the 5 cells `UR, SC, ST, OBC, EWS` of each post. */
export const SO1_VIEW: SeatMatrixView = {
  horizontalKinds: SM1_VIEW.horizontalKinds,
  posts: [
    {
      ...SO1_REPORT.posts[0],
      names: { en: 'Sub-Inspector', bn: 'সাব-ইন্সপেক্টর' },
      cells: {
        UR: sm1Cell(40, { exsm: 2, cv: 4, hg_nvf: 2, sports: 1 }, null),
        SC: sm1Cell(22, { exsm: 1, cv: 2 }, null),
        ST: sm1Cell(6, {}, null),
        OBC: sm1Cell(17, { msp: 1 }, null),
        EWS: sm1Cell(15, { others: 1 }, null),
      },
    },
    {
      ...SO1_REPORT.posts[1],
      names: { en: 'Lady Sub-Inspector', bn: 'লেডি সাব-ইন্সপেক্টর' },
      cells: {
        UR: sm1Cell(8, { cv: 1 }, female(8)),
        SC: sm1Cell(4, {}, female(4)),
        ST: sm1Cell(1, {}, female(1)),
        OBC: sm1Cell(4, {}, female(4)),
        EWS: sm1Cell(3, {}, female(3)),
      },
    },
  ],
  totals: SO1_REPORT.totals,
};
