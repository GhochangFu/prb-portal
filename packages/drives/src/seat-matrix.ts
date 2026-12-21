import { childPath, keyPath } from './errors.js';
import type { ErrorList } from './errors.js';
import { checkKeys, checkNames, isIntegerIn, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS } from './limits.js';
import type {
  GenderSplit,
  HorizontalKindFacts,
  ObcForm,
  PostFacts,
  SeatCellFacts,
  SeatMatrixFacts,
  SeatMatrixPostReport,
  SeatMatrixReport,
  SeatPostFacts,
  VerticalCategory,
  VerticalRecord,
} from './types.js';

/** The vertical categories of the split form (R1-11; the past drives), in the order of each output. */
export const VERTICAL_CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'] as const;
/** The vertical categories of the single form (R1-89), in the order of each output. */
export const SINGLE_OBC_VERTICAL_CATEGORIES = ['UR', 'SC', 'ST', 'OBC', 'EWS'] as const;
/**
 * The option codes of the category field that each form needs (R1-89). They are the 2 code sets of
 * `CATEGORY_CODES.OBC` of `@prb/eligibility` (that package depends on this one; a test of
 * `@prb/eligibility` compares the 2).
 */
export const OBC_FORM_OPTIONS = { single: ['O'], split: ['A', 'B'] } as const;
/**
 * The option codes of the category field that each form refuses (owner answer Q4 of #118,
 * 2026-12-21): a single-form drive has no option `A` or `B`. The split form refuses no code (the
 * past drives have `A`, `B` and `O`).
 */
export const OBC_FORM_REFUSED_OPTIONS = { single: ['A', 'B'], split: [] } as const;
/** The keys of a split by gender, in the order of each output. */
export const GENDER_KEYS = ['M', 'F', 'T'] as const;
/** The pattern of the code of a post and of a horizontal kind. A code is data only. */
export const SEAT_CODE_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

const POST_KEYS = ['code', 'names', 'total'];
const KIND_KEYS = ['code', 'names'];
const MATRIX_KEYS = ['horizontalKinds', 'posts'];
const ENTRY_KEYS = ['post', 'vertical'];
const CELL_KEYS = ['seats', 'horizontal', 'byGender'];
const COMMON_CATEGORIES = ['UR', 'SC', 'ST', 'EWS'] as const;
/** Each key that `vertical` can have in 1 of the 2 forms. */
const VERTICAL_KEYS = ['UR', 'SC', 'ST', 'OBC', 'OBC-A', 'OBC-B', 'EWS'];

/** The vertical categories of a form, in the order of each output. */
export function verticalCategoriesOf(form: ObcForm): readonly VerticalCategory[] {
  return form === 'single' ? SINGLE_OBC_VERTICAL_CATEGORIES : VERTICAL_CATEGORIES;
}

type EntryForm = ObcForm | 'mixed' | 'none';

/** R1-89: the OBC form of 1 entry of `seatMatrix.posts`. Only the own keys count, not the values. */
function entryFormOf(entry: Json): EntryForm {
  const vertical = isObject(entry) ? entry.vertical : undefined;
  if (!isObject(vertical)) {
    return 'none';
  }
  const single = Object.hasOwn(vertical, 'OBC');
  const split = Object.hasOwn(vertical, 'OBC-A') || Object.hasOwn(vertical, 'OBC-B');
  if (single && split) {
    return 'mixed';
  }
  if (single) {
    return 'single';
  }
  return split ? 'split' : 'none';
}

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
 * A post has a split by gender in each of the cells of `categories` or in none (owner answer Q2).
 * A cell has a split when it has the key `byGender` (also with a value that is not valid). When 1
 * or more cells have a split, each other cell that is an object gets `gender_split_partial`.
 */
function checkSplitInAllCells(
  vertical: JsonObject,
  categories: readonly VerticalCategory[],
  path: string,
  errors: ErrorList,
): void {
  const cells = categories.flatMap((category) => {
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

/**
 * The cells of an entry and the sum of their seats, or `null` when 1 of them is missing or not
 * valid. `categories` is `null` for an entry with a form error (R1-89): the entry gets
 * `seat_obc_form_mixed`, only its 4 common cells are checked, and the result is `null`.
 */
function checkVertical(
  entry: JsonObject,
  kinds: readonly string[] | null,
  categories: readonly VerticalCategory[] | null,
  path: string,
  errors: ErrorList,
): { vertical: VerticalRecord<SeatCellFacts>; sum: number } | null {
  const value = required(entry, 'vertical', path, errors);
  if (value === undefined) {
    return null;
  }
  const at = childPath(path, 'vertical');
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return null;
  }
  if (categories === null) {
    errors.add(at, 'seat_obc_form_mixed');
    checkKeys(value, VERTICAL_KEYS, at, errors);
    for (const category of COMMON_CATEGORIES) {
      checkCell(value, category, kinds, at, errors);
    }
    checkSplitInAllCells(value, COMMON_CATEGORIES, at, errors);
    return null;
  }
  checkKeys(value, categories, at, errors);
  const cells = categories.map(
    (category) => [category, checkCell(value, category, kinds, at, errors)] as const,
  );
  checkSplitInAllCells(value, categories, at, errors);
  const valid = cells.flatMap(([category, cell]) =>
    cell === null ? [] : [[category, cell] as const],
  );
  if (valid.length !== cells.length) {
    return null;
  }
  return {
    vertical: Object.fromEntries(valid) as VerticalRecord<SeatCellFacts>,
    sum: valid.reduce((count, [, cell]) => count + cell.seats, 0),
  };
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

/** The checked entries of `seatMatrix.posts` and the OBC form of the matrix (R1-89). */
interface CheckedEntries {
  entries: SeatPostFacts[];
  categories: readonly VerticalCategory[];
  /** `null`: no entry has a form, or 1 or more entries have a form error. */
  obcForm: ObcForm | null;
}

/**
 * The entries of `seatMatrix.posts`, with the reference checks and the sum check of each post. The
 * form of the matrix is the form of the first entry with the single or the split form (R1-89).
 */
function checkEntries(
  matrix: JsonObject,
  known: ReadonlyMap<string, number | null> | null,
  kinds: readonly string[] | null,
  errors: ErrorList,
): CheckedEntries | null {
  const value = required(matrix, 'posts', 'seatMatrix', errors);
  if (value === undefined) {
    return null;
  }
  const list = listOf(value, 1, DRIVE_LIMITS.posts, 'seatMatrix.posts', errors);
  if (list === null) {
    return null;
  }
  const forms = list.map(entryFormOf);
  const detected =
    forms.find((form): form is ObcForm => form === 'single' || form === 'split') ?? null;
  // No entry with a form: the split form applies, so the R1-11 errors do not change.
  const categories = verticalCategoriesOf(detected ?? 'split');
  /** An entry with the mixed form, or with the form that is not the form of the matrix. */
  const isWrongForm = (form: EntryForm): boolean =>
    form === 'mixed' || (form !== 'none' && form !== detected);
  const matched = new Set<string>();
  const entries: SeatPostFacts[] = [];
  list.forEach((entry, index) => {
    const at = `seatMatrix.posts[${String(index)}]`;
    if (!isObject(entry)) {
      errors.add(at, 'invalid_value');
      return;
    }
    checkKeys(entry, ENTRY_KEYS, at, errors);
    const wrongForm = isWrongForm(forms[index] ?? 'none');
    const { post, first } = checkEntryPost(entry, at, known, matched, errors);
    const checked = checkVertical(entry, kinds, wrongForm ? null : categories, at, errors);
    if (post === null || checked === null) {
      return;
    }
    const total = known?.get(post) ?? null;
    if (first && total !== null && checked.sum !== total) {
      errors.add(childPath(at, 'vertical'), 'seat_total_mismatch', {
        expected: total,
        actual: checked.sum,
      });
    }
    entries.push({ post, vertical: checked.vertical });
  });
  if (known !== null) {
    for (const code of known.keys()) {
      if (!matched.has(code)) {
        errors.add('seatMatrix.posts', 'seat_post_missing', { post: code });
      }
    }
  }
  return { entries, categories, obcForm: forms.some(isWrongForm) ? null : detected };
}

function checkMatrix(
  root: JsonObject,
  known: ReadonlyMap<string, number | null> | null,
  errors: ErrorList,
): { facts: SeatMatrixFacts | null; obcForm: ObcForm | null } {
  const value = root.seatMatrix;
  if (value === undefined) {
    return { facts: null, obcForm: null };
  }
  if (!isObject(value)) {
    errors.add('seatMatrix', 'invalid_value');
    return { facts: null, obcForm: null };
  }
  const before = errors.size;
  checkKeys(value, MATRIX_KEYS, 'seatMatrix', errors);
  const horizontalKinds = checkKinds(value, errors);
  const checked = checkEntries(value, known, horizontalKinds?.codes ?? null, errors);
  const obcForm = checked?.obcForm ?? null;
  if (errors.size !== before || horizontalKinds === null || checked === null) {
    return { facts: null, obcForm };
  }
  return {
    facts: {
      horizontalKinds: horizontalKinds.facts,
      // A new list: the loader freezes the facts, and must not freeze the exported constant.
      categories: [...checked.categories],
      posts: checked.entries,
    },
    obcForm,
  };
}

/**
 * Checks the root keys `posts` and `seatMatrix` (R1-11). Each value is `null` when the file has no
 * key or the key has an error. `obcForm` is the form of the matrix for the link check (R1-89):
 * `null` when the file has no matrix, no entry has a form, or an entry has a form error.
 */
export function checkSeats(
  root: JsonObject,
  errors: ErrorList,
): {
  posts: PostFacts[] | null;
  seatMatrix: SeatMatrixFacts | null;
  obcForm: ObcForm | null;
} {
  const posts = checkPosts(root, errors);
  const matrix = checkMatrix(root, posts.known, errors);
  return { posts: posts.facts, seatMatrix: matrix.facts, obcForm: matrix.obcForm };
}

/** The cell of a category of the form of the matrix. The loader gives each cell of `categories`. */
function cellOf(entry: SeatPostFacts, category: VerticalCategory): SeatCellFacts {
  const cell = Object.hasOwn(entry.vertical, category) ? entry.vertical[category] : undefined;
  if (cell === undefined) {
    throw new Error('seat matrix: no cell');
  }
  return cell;
}

/** The sum of each category over a list of rows, in the order of `categories`. */
function sumVertical(
  categories: readonly VerticalCategory[],
  rows: readonly VerticalRecord<number>[],
): VerticalRecord<number> {
  return Object.fromEntries(
    categories.map((category) => [
      category,
      rows.reduce((sum, row) => sum + (row[category] ?? 0), 0),
    ]),
  ) as VerticalRecord<number>;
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
 * The totals of 1 post. `byGender` is the sum of the splits of the cells of the form, or `null`
 * when the post has no split (the loader allows a split in each cell or in none).
 */
function postReport(
  post: PostFacts,
  entry: SeatPostFacts,
  categories: readonly VerticalCategory[],
  codes: readonly string[],
) {
  const pairs = categories.map((category) => [category, cellOf(entry, category)] as const);
  const cells = pairs.map(([, cell]) => cell);
  const vertical = Object.fromEntries(
    pairs.map(([category, cell]) => [category, cell.seats]),
  ) as VerticalRecord<number>;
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
    return entry === undefined ? [] : [postReport(post, entry, matrix.categories, codes)];
  });
  return {
    posts: reports,
    totals: {
      total: reports.reduce((sum, report) => sum + report.total, 0),
      vertical: sumVertical(
        matrix.categories,
        reports.map((report) => report.vertical),
      ),
      horizontal: sumHorizontal(
        codes,
        reports.map((report) => report.horizontal),
      ),
    },
  };
}
