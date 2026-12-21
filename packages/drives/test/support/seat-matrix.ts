import { edited, setAt } from './edit.js';
import type { FileCopy, JsonObject } from './edit.js';
import { drivePath } from './files.js';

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

/** SO1 with a change, as version `version` (SO2 for 2, SO3 for 3). */
export function so1(change: (config: JsonObject) => void = () => undefined, version = 1): FileCopy {
  return versionCopy(version, (config) => {
    config.posts = sm1Posts();
    config.seatMatrix = so1Matrix();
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
  });
}
