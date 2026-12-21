import { edited, setAt } from './edit.js';
import type { FileCopy, JsonObject } from './edit.js';
import { driveBytes, drivePath, driveText } from './files.js';

/** The drive of the seat matrix fixtures (R1-11). The seat numbers are made up. */
export const SEAT_DRIVE = 'kp_si_2023';
/** The paths of the `vertical` nodes of the 2 entries of SM1. */
export const SI = 'seatMatrix.posts[0].vertical';
export const LSI = 'seatMatrix.posts[1].vertical';

/** The Bengali texts of the fixtures, in NFC. */
export const BENGALI = {
  si: 'সাব-ইন্সপেক্টর',
  lsi: 'লেডি সাব-ইন্সপেক্টর',
  exsm: 'প্রাক্তন সৈনিক',
  cv: 'সিভিক ভলান্টিয়ার',
  hgNvf: 'হোমগার্ড / এনভিএফ',
  msp: 'এমএসপি',
  sports: 'খেলোয়াড়',
  others: 'অন্যান্য',
  post: 'পদ',
  kind: 'শ্রেণি',
} as const;

/** The 2 root posts of SM1. */
export function sm1Posts(): JsonObject[] {
  return [
    { code: 'si', names: { en: 'Sub-Inspector', bn: BENGALI.si }, total: 100 },
    { code: 'lsi', names: { en: 'Lady Sub-Inspector', bn: BENGALI.lsi }, total: 20 },
  ];
}

/** The 6 horizontal kinds of SM1, in this order. */
export function sm1Kinds(): JsonObject[] {
  return [
    { code: 'exsm', names: { en: 'Ex-servicemen', bn: BENGALI.exsm } },
    { code: 'cv', names: { en: 'Civic volunteer', bn: BENGALI.cv } },
    { code: 'hg_nvf', names: { en: 'Home guard / NVF', bn: BENGALI.hgNvf } },
    { code: 'msp', names: { en: 'MSP', bn: BENGALI.msp } },
    { code: 'sports', names: { en: 'Sports', bn: BENGALI.sports } },
    { code: 'others', names: { en: 'Others', bn: BENGALI.others } },
  ];
}

/** The seat matrix of SM1: `{ horizontalKinds, posts }`. */
export function sm1Matrix(): JsonObject {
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
export function so1Matrix(): JsonObject {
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

/** A copy of the committed file as version `version`, with a change. */
function versionCopy(version: number, change: (config: JsonObject) => void): FileCopy {
  return edited(
    SEAT_DRIVE,
    (config) => {
      if (version !== 1) {
        setAt(config, 'version', version);
        setAt(config, 'rules.version', `${SEAT_DRIVE}.v${String(version)}`);
      }
      change(config);
    },
    drivePath(SEAT_DRIVE, `v${String(version)}.json`),
  );
}

/** SM1 with a change, as version `version` (the path is drives/kp_si_2023/v<version>.json). */
export function sm1(change: (config: JsonObject) => void = () => undefined, version = 1): FileCopy {
  return versionCopy(version, (config) => {
    config.posts = sm1Posts();
    config.seatMatrix = sm1Matrix();
    change(config);
  });
}

/**
 * SO1 with a change, as version `version` (SO2 for 2, SO3 for 3). The category pick-list is `PL.O`
 * (owner answer Q4 of #118): the change can set another list with `pickList`.
 */
export function so1(change: (config: JsonObject) => void = () => undefined, version = 1): FileCopy {
  return versionCopy(version, (config) => {
    config.posts = sm1Posts();
    config.seatMatrix = so1Matrix();
    // Owner answer Q4 of #118: a single-form drive has the option O and no option A or B.
    pickList(PL.O)(config);
    change(config);
  });
}

/** SP1: the committed file with only `posts`. */
export function sp1(change: (config: JsonObject) => void = () => undefined): FileCopy {
  return versionCopy(1, (config) => {
    config.posts = sm1Posts();
    change(config);
  });
}

/** K1 as version `version` (K2 for 2). */
export function k1(version = 1): FileCopy {
  return versionCopy(version, () => undefined);
}

/** A code with 2 digits: `p07`, `k20`. */
export function numbered(prefix: string, index: number): string {
  return `${prefix}${String(index).padStart(2, '0')}`;
}

/**
 * SMX of TC-R1-11-24: 50 posts, 20 kinds, each `total`, UR `seats` and split at its largest value.
 * Each kind has 50000 seats in UR, so the sum of the 20 kinds is equal to the UR `seats`.
 */
export function smx(): FileCopy {
  const max = 1_000_000;
  const kindSeats = max / 20;
  const kinds = Array.from({ length: 20 }, (_, index) => numbered('k', index + 1));
  const posts = Array.from({ length: 50 }, (_, index) => numbered('p', index + 1));
  const empty = { seats: 0, byGender: {} };
  return versionCopy(1, (config) => {
    config.posts = posts.map((code) => ({
      code,
      names: { en: `Post ${code}`, bn: BENGALI.post },
      total: max,
    }));
    config.seatMatrix = {
      horizontalKinds: kinds.map((code) => ({
        code,
        names: { en: `Kind ${code}`, bn: BENGALI.kind },
      })),
      posts: posts.map((post) => ({
        post,
        vertical: {
          UR: {
            seats: max,
            horizontal: Object.fromEntries(kinds.map((kind) => [kind, kindSeats])),
            byGender: { M: max },
          },
          SC: empty,
          ST: empty,
          'OBC-A': empty,
          'OBC-B': empty,
          EWS: empty,
        },
      })),
    };
  });
}

/**
 * SOX of TC-R1-89-18: SMX with the single form. The cell `OBC` has the largest values (the 20
 * kinds and the split); the cells UR, SC, ST and EWS are 0.
 */
export function sox(): FileCopy {
  const max = 1_000_000;
  const kindSeats = max / 20;
  const kinds = Array.from({ length: 20 }, (_, index) => numbered('k', index + 1));
  const posts = Array.from({ length: 50 }, (_, index) => numbered('p', index + 1));
  const empty = { seats: 0, byGender: {} };
  return versionCopy(1, (config) => {
    config.posts = posts.map((code) => ({
      code,
      names: { en: `Post ${code}`, bn: BENGALI.post },
      total: max,
    }));
    config.seatMatrix = {
      horizontalKinds: kinds.map((code) => ({
        code,
        names: { en: `Kind ${code}`, bn: BENGALI.kind },
      })),
      posts: posts.map((post) => ({
        post,
        vertical: {
          UR: empty,
          SC: empty,
          ST: empty,
          OBC: {
            seats: max,
            horizontal: Object.fromEntries(kinds.map((kind) => [kind, kindSeats])),
            byGender: { M: max },
          },
          EWS: empty,
        },
      })),
    };
    pickList(PL.O)(config);
  });
}

/** The option codes of the category pick-lists of the R1-89 test-case file. */
export const PL = {
  ALL: ['G', 'A', 'B', 'O', 'C', 'T'],
  O: ['G', 'O', 'C', 'T'],
  AB: ['G', 'A', 'B', 'C', 'T'],
  AO: ['G', 'A', 'O', 'C', 'T'],
  BO: ['G', 'B', 'O', 'C', 'T'],
  A: ['G', 'A', 'C', 'T'],
  GCT: ['G', 'C', 'T'],
} as const;

function categoryField(config: JsonObject): JsonObject {
  const form = (config.rules as JsonObject).form as JsonObject;
  const field = (form.fields as JsonObject[]).find((entry) => entry.id === 'category');
  if (field === undefined) {
    throw new Error('no field category');
  }
  return field;
}

/** The options of the field `category` of the committed `kp_si_2023` file (new objects). */
function committedOptions(): JsonObject[] {
  return categoryField(JSON.parse(driveText(SEAT_DRIVE)) as JsonObject).options as JsonObject[];
}

/**
 * The committed candidates of `kp_si_2023` for a single-form copy (`PL.O`): each candidate with the
 * category `A` or `B` gets `O`. The 3 codes have the same age band and fee row in the committed
 * rules, so each expected value stays true.
 */
export function singleObcCandidates(): Uint8Array {
  const file = JSON.parse(
    new TextDecoder().decode(driveBytes(SEAT_DRIVE, 'v1.candidates.json')),
  ) as {
    candidates: { values: Record<string, unknown> }[];
  };
  for (const candidate of file.candidates) {
    if (candidate.values.category === 'A' || candidate.values.category === 'B') {
      candidate.values.category = 'O';
    }
  }
  return new TextEncoder().encode(`${JSON.stringify(file, null, 2)}\n`);
}

/**
 * A change that gives the field `category` the committed options with these codes (in this
 * order; also a code that an earlier change removed), then the extra options. A code that is
 * removed is also removed from the `values` of each age band and each fee row that reads
 * `category`; a band or a row with no value left is removed. So the only error of the file comes
 * from the seat matrix.
 */
export function pickList(
  codes: readonly string[],
  extra: readonly JsonObject[] = [],
): (config: JsonObject) => void {
  return (config) => {
    const field = categoryField(config);
    const options = [...(field.options as JsonObject[]), ...committedOptions()];
    field.options = [
      ...codes.map((code) => {
        const option = options.find((entry) => entry.code === code);
        if (option === undefined) {
          throw new Error(`no option ${code}`);
        }
        return option;
      }),
      ...extra,
    ];
    const kept = new Set<unknown>([...codes, ...extra.map((option) => option.code)]);
    const keep = (entry: JsonObject): boolean => {
      const when = entry.when as JsonObject | undefined;
      if (when?.field !== 'category' || !Array.isArray(when.values)) {
        return true;
      }
      when.values = (when.values as unknown[]).filter((code) => kept.has(code));
      return (when.values as unknown[]).length > 0;
    };
    const rules = config.rules as JsonObject;
    const age = rules.age as JsonObject;
    age.bands = (age.bands as JsonObject[]).filter(keep);
    const fee = rules.fee as JsonObject;
    fee.rows = (fee.rows as JsonObject[]).filter(keep);
  };
}

/** A change after which the file has no field with the ID `category` (the ID is `category_x`). */
export function renameCategoryField(config: JsonObject): void {
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (typeof node === 'object' && node !== null) {
      const object = node as JsonObject;
      if (object.field === 'category') {
        object.field = 'category_x';
      }
      Object.values(object).forEach(walk);
    }
  };
  walk(config.rules);
  categoryField(config).id = 'category_x';
}
