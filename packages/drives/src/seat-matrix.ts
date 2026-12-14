import { childPath, keyPath } from './errors.js';
import type { ErrorList } from './errors.js';
import { checkKeys, checkNames, isIntegerIn, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import type {
  GenderSplit,
  HorizontalKindFacts,
  PostFacts,
  SeatCellFacts,
  SeatMatrixFacts,
  SeatMatrixPostReport,
  SeatMatrixReport,
  SeatPostFacts,
  VerticalCategory,
} from './types.js';

/** The vertical categories of the seat matrix, in the order of each output. */
export const VERTICAL_CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'] as const;
/** The keys of a split by gender, in the order of each output. */
export const GENDER_KEYS = ['M', 'F', 'T'] as const;
/** The pattern of the code of a post and of a horizontal kind. A code is data only. */
export const SEAT_CODE_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

const POST_KEYS = ['code', 'names', 'total'];
const KIND_KEYS = ['code', 'names'];
const MATRIX_KEYS = ['horizontalKinds', 'posts'];
const ENTRY_KEYS = ['post', 'vertical'];
const CELL_KEYS = ['seats', 'horizontal', 'byGender'];

/** The root posts: the facts, and the total (or `null` with an error) of each known code. */
interface CheckedPosts {
  facts: PostFacts[] | null;
  /** `null`: root `posts` is not a list of 1 to 50 entries (no reference check). */
  known: Map<string, number | null> | null;
}

/** A number of seats from 0 to 1000000. */
function isSeatCount(value: Json | undefined): value is number {
  return isIntegerIn(value, 0, DRIVE_LIMITS.seatCount);
}

/** A list with `min` to `max` entries, else `null` with the error `invalid_value`. */
function listOf(
  value: Json,
  min: number,
  max: number,
  path: string,
  errors: ErrorList,
): Json[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    errors.add(path, 'invalid_value');
    return null;
  }
  return value;
}

/** The code of an entry, or `null` with an error. A code that an earlier entry has is a duplicate. */
function checkCode(
  entry: JsonObject,
  path: string,
  seen: ReadonlySet<string>,
  errors: ErrorList,
): string | null {
  const value = required(entry, 'code', path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'code');
  if (typeof value !== 'string' || !SEAT_CODE_PATTERN.test(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  if (seen.has(value)) {
    errors.add(at, 'duplicate_code');
    return null;
  }
  return value;
}

function checkPosts(root: JsonObject, errors: ErrorList): CheckedPosts {
  const value = root.posts;
  if (value === undefined) {
    if (root.seatMatrix !== undefined) {
      errors.add('posts', 'missing');
    }
    return { facts: null, known: null };
  }
  const list = listOf(value, 1, DRIVE_LIMITS.posts, 'posts', errors);
  if (list === null) {
    return { facts: null, known: null };
  }
  const before = errors.size;
  const known = new Map<string, number | null>();
  const facts: PostFacts[] = [];
  list.forEach((entry, index) => {
    const at = `posts[${String(index)}]`;
    if (!isObject(entry)) {
      errors.add(at, 'invalid_value');
      return;
    }
    checkKeys(entry, POST_KEYS, at, errors);
    const code = checkCode(entry, at, new Set(known.keys()), errors);
    const names = checkNames(entry, at, errors);
    const total = required(entry, 'total', at, errors);
    const validTotal = isSeatCount(total) ? total : null;
    if (total !== undefined && validTotal === null) {
      errors.add(childPath(at, 'total'), 'invalid_value');
    }
    if (code === null) {
      return;
    }
    known.set(code, validTotal);
    if (names !== null && validTotal !== null) {
      facts.push({ code, names, total: validTotal });
    }
  });
  return { facts: errors.size === before ? facts : null, known };
}

/** The horizontal kinds: the facts and the known codes (the first entry of each valid code). */
interface CheckedKinds {
  facts: HorizontalKindFacts[];
  codes: string[];
}

/** The horizontal kinds, or `null` (with an error) when the key is missing or not a valid list. */
function checkKinds(matrix: JsonObject, errors: ErrorList): CheckedKinds | null {
  const value = required(matrix, 'horizontalKinds', 'seatMatrix', errors);
  if (value === undefined) {
    return null;
  }
  const list = listOf(value, 0, DRIVE_LIMITS.horizontalKinds, 'seatMatrix.horizontalKinds', errors);
  if (list === null) {
    return null;
  }
  const facts: HorizontalKindFacts[] = [];
  const seen = new Set<string>();
  list.forEach((entry, index) => {
    const at = `seatMatrix.horizontalKinds[${String(index)}]`;
    if (!isObject(entry)) {
      errors.add(at, 'invalid_value');
      return;
    }
    checkKeys(entry, KIND_KEYS, at, errors);
    const code = checkCode(entry, at, seen, errors);
    const names = checkNames(entry, at, errors);
    if (code === null) {
      return;
    }
    seen.add(code);
    if (names !== null) {
      facts.push({ code, names });
    }
  });
  return { facts, codes: [...seen] };
}

/**
 * The numbers of `horizontal` of a cell, for each known kind (0 when the cell does not write it).
 * The sum check of the cell runs only when its `seats` and each counted number are valid; a kind
 * above the `seats` also gives the sum error.
 */
function checkHorizontal(
  cell: JsonObject,
  seats: number | null,
  kinds: readonly string[] | null,
  path: string,
  errors: ErrorList,
): Record<string, number> {
  const value = cell.horizontal;
  const at = childPath(path, 'horizontal');
  const codes = kinds ?? [];
  if (value === undefined || !isObject(value)) {
    if (value !== undefined) {
      errors.add(at, 'invalid_value');
    }
    return Object.fromEntries(codes.map((code) => [code, 0]));
  }
  let sum = 0;
  let valid = true;
  for (const key of Object.keys(value)) {
    const keyAt = keyPath(at, key);
    if (kinds !== null && !codes.includes(key)) {
      errors.add(keyAt, 'unknown_horizontal_kind');
      continue;
    }
    const number = value[key];
    if (!isSeatCount(number)) {
      errors.add(keyAt, 'invalid_value');
      valid = false;
      continue;
    }
    sum += number;
    if (seats !== null && number > seats) {
      errors.add(keyAt, 'horizontal_above_vertical', { max: seats });
    }
  }
  if (valid && seats !== null && sum > seats) {
    errors.add(path, 'horizontal_sum_above_vertical', { max: seats });
  }
  return Object.fromEntries(
    codes.map((code) => {
      const number = Object.hasOwn(value, code) ? value[code] : 0;
      return [code, isSeatCount(number) ? number : 0];
    }),
  );
}

/** The split by gender of a cell, or `null` when the cell has none. */
function checkByGender(
  cell: JsonObject,
  seats: number | null,
  path: string,
  errors: ErrorList,
): GenderSplit | null {
  const value = cell.byGender;
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'byGender');
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  checkKeys(value, GENDER_KEYS, at, errors);
  const split: GenderSplit = { M: 0, F: 0, T: 0 };
  let valid = true;
  for (const key of GENDER_KEYS) {
    if (!Object.hasOwn(value, key)) {
      continue;
    }
    const number = value[key];
    if (isSeatCount(number)) {
      split[key] = number;
    } else {
      errors.add(childPath(at, key), 'invalid_value');
      valid = false;
    }
  }
  const sum = split.M + split.F + split.T;
  if (valid && seats !== null && sum !== seats) {
    errors.add(at, 'gender_split_mismatch', { expected: seats, actual: sum });
  }
  return split;
}

/** 1 cell, or `null` with an error when the cell or its `seats` is not valid. */
function checkCell(
  vertical: JsonObject,
  category: VerticalCategory,
  kinds: readonly string[] | null,
  path: string,
  errors: ErrorList,
): SeatCellFacts | null {
  const value = required(vertical, category, path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, category);
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  checkKeys(value, CELL_KEYS, at, errors);
  const seatsValue = required(value, 'seats', at, errors);
  const seats = isSeatCount(seatsValue) ? seatsValue : null;
  if (seatsValue !== undefined && seats === null) {
    errors.add(childPath(at, 'seats'), 'invalid_value');
  }
  const horizontal = checkHorizontal(value, seats, kinds, at, errors);
  const byGender = checkByGender(value, seats, at, errors);
  return seats === null ? null : { seats, horizontal, byGender };
}

/**
 * A post has a split by gender in each of its 6 cells or in none (owner answer Q2). A cell has a
 * split when it has the key `byGender` (also with a value that is not valid). When 1 or more cells
 * have a split, each other cell that is an object gets `gender_split_partial`.
 */
function checkSplitInAllCells(vertical: JsonObject, path: string, errors: ErrorList): void {
  const cells = VERTICAL_CATEGORIES.flatMap((category) => {
    const cell = Object.hasOwn(vertical, category) ? vertical[category] : undefined;
    return isObject(cell) ? [{ category, split: Object.hasOwn(cell, 'byGender') }] : [];
  });
  if (!cells.some((cell) => cell.split)) {
    return;
  }
  for (const cell of cells) {
    if (!cell.split) {
      errors.add(childPath(path, cell.category), 'gender_split_partial');
    }
  }
}

/** The 6 cells of an entry, or `null` when 1 of them is missing or not valid. */
function checkVertical(
  entry: JsonObject,
  kinds: readonly string[] | null,
  path: string,
  errors: ErrorList,
): Record<VerticalCategory, SeatCellFacts> | null {
  const value = required(entry, 'vertical', path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'vertical');
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  checkKeys(value, VERTICAL_CATEGORIES, at, errors);
  const cells = VERTICAL_CATEGORIES.map(
    (category) => [category, checkCell(value, category, kinds, at, errors)] as const,
  );
  checkSplitInAllCells(value, at, errors);
  if (cells.some(([, cell]) => cell === null)) {
    return null;
  }
  return Object.fromEntries(cells) as Record<VerticalCategory, SeatCellFacts>;
}

/** The post of an entry, and whether it is the first entry of a known post. */
function checkEntryPost(
  entry: JsonObject,
  path: string,
  known: ReadonlyMap<string, number | null> | null,
  matched: Set<string>,
  errors: ErrorList,
): { post: string | null; first: boolean } {
  const value = required(entry, 'post', path, errors);
  if (value === undefined) {
    return { post: null, first: false };
  }
  const at = childPath(path, 'post');
  if (typeof value !== 'string') {
    errors.add(at, 'invalid_value');
    return { post: null, first: false };
  }
  if (known === null) {
    return { post: value, first: false };
  }
  if (!known.has(value)) {
    errors.add(at, 'seat_post_unknown');
    return { post: null, first: false };
  }
  if (matched.has(value)) {
    errors.add(at, 'seat_post_duplicate');
    return { post: null, first: false };
  }
  matched.add(value);
  return { post: value, first: true };
}

/** The entries of `seatMatrix.posts`, with the reference checks and the sum check of each post. */
function checkEntries(
  matrix: JsonObject,
  known: ReadonlyMap<string, number | null> | null,
  kinds: readonly string[] | null,
  errors: ErrorList,
): SeatPostFacts[] | null {
  const value = required(matrix, 'posts', 'seatMatrix', errors);
  if (value === undefined) {
    return null;
  }
  const list = listOf(value, 1, DRIVE_LIMITS.posts, 'seatMatrix.posts', errors);
  if (list === null) {
    return null;
  }
  const matched = new Set<string>();
  const entries: SeatPostFacts[] = [];
  list.forEach((entry, index) => {
    const at = `seatMatrix.posts[${String(index)}]`;
    if (!isObject(entry)) {
      errors.add(at, 'invalid_value');
      return;
    }
    checkKeys(entry, ENTRY_KEYS, at, errors);
    const { post, first } = checkEntryPost(entry, at, known, matched, errors);
    const vertical = checkVertical(entry, kinds, at, errors);
    if (post === null || vertical === null) {
      return;
    }
    const total = known?.get(post) ?? null;
    const sum = VERTICAL_CATEGORIES.reduce(
      (count, category) => count + vertical[category].seats,
      0,
    );
    if (first && total !== null && sum !== total) {
      errors.add(childPath(at, 'vertical'), 'seat_total_mismatch', {
        expected: total,
        actual: sum,
      });
    }
    entries.push({ post, vertical });
  });
  if (known !== null) {
    for (const code of known.keys()) {
      if (!matched.has(code)) {
        errors.add('seatMatrix.posts', 'seat_post_missing', { post: code });
      }
    }
  }
  return entries;
}

function checkMatrix(
  root: JsonObject,
  known: ReadonlyMap<string, number | null> | null,
  errors: ErrorList,
): SeatMatrixFacts | null {
  const value = root.seatMatrix;
  if (value === undefined) {
    return null;
  }
  if (!isObject(value)) {
    errors.add('seatMatrix', 'invalid_value');
    return null;
  }
  const before = errors.size;
  checkKeys(value, MATRIX_KEYS, 'seatMatrix', errors);
  const horizontalKinds = checkKinds(value, errors);
  const posts = checkEntries(value, known, horizontalKinds?.codes ?? null, errors);
  if (errors.size !== before || horizontalKinds === null || posts === null) {
    return null;
  }
  return { horizontalKinds: horizontalKinds.facts, posts };
}

/**
 * Checks the root keys `posts` and `seatMatrix` (R1-11). Each value is `null` when the file has no
 * key or the key has an error.
 */
export function checkSeats(
  root: JsonObject,
  errors: ErrorList,
): { posts: PostFacts[] | null; seatMatrix: SeatMatrixFacts | null } {
  const posts = checkPosts(root, errors);
  const seatMatrix = checkMatrix(root, posts.known, errors);
  return { posts: posts.facts, seatMatrix };
}

/** The sum of each category over a list of rows, in the order of `VERTICAL_CATEGORIES`. */
function sumVertical(
  rows: readonly Record<VerticalCategory, number>[],
): Record<VerticalCategory, number> {
  return Object.fromEntries(
    VERTICAL_CATEGORIES.map((category) => [
      category,
      rows.reduce((sum, row) => sum + row[category], 0),
    ]),
  ) as Record<VerticalCategory, number>;
}

/** The sum of each kind over a list of rows, in the order of `codes`. */
function sumHorizontal(
  codes: readonly string[],
  rows: readonly Record<string, number>[],
): Record<string, number> {
  return Object.fromEntries(
    codes.map((code) => [
      code,
      rows.reduce((sum, row) => sum + (Object.hasOwn(row, code) ? (row[code] ?? 0) : 0), 0),
    ]),
  );
}

/**
 * The totals of 1 post. `byGender` is the sum of the splits of the 6 cells, or `null` when the post
 * has no split (the loader allows a split in each cell or in none).
 */
function postReport(post: PostFacts, entry: SeatPostFacts, codes: readonly string[]) {
  const cells = VERTICAL_CATEGORIES.map((category) => entry.vertical[category]);
  const vertical = Object.fromEntries(
    VERTICAL_CATEGORIES.map((category) => [category, entry.vertical[category].seats]),
  ) as Record<VerticalCategory, number>;
  const splits = cells.map((cell) => cell.byGender);
  const byGender = splits.every((split) => split !== null)
    ? Object.fromEntries(
        GENDER_KEYS.map((key) => [key, splits.reduce((sum, split) => sum + split[key], 0)]),
      )
    : null;
  const report: SeatMatrixPostReport = {
    post: post.code,
    total: post.total,
    vertical,
    horizontal: sumHorizontal(
      codes,
      cells.map((cell) => cell.horizontal),
    ),
    byGender: byGender as GenderSplit | null,
  };
  return report;
}

/** The totals of a checked seat matrix (R1-11). The posts come in the order of `posts`. */
export function seatMatrixTotals(
  posts: readonly PostFacts[],
  matrix: SeatMatrixFacts,
): SeatMatrixReport {
  const codes = matrix.horizontalKinds.map((kind) => kind.code);
  const entries = new Map(matrix.posts.map((entry) => [entry.post, entry]));
  const reports = posts.flatMap((post) => {
    const entry = entries.get(post.code);
    return entry === undefined ? [] : [postReport(post, entry, codes)];
  });
  return {
    posts: reports,
    totals: {
      total: reports.reduce((sum, report) => sum + report.total, 0),
      vertical: sumVertical(reports.map((report) => report.vertical)),
      horizontal: sumHorizontal(
        codes,
        reports.map((report) => report.horizontal),
      ),
    },
  };
}
