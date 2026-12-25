// The form contract of the seat matrix of a draft (R1-108, "Console pages and the form contract" of
// the plan): 1 form has the whole matrix. The names of its fields, by index from 0:
//   kinds (count), seat-kind-<k>-code, -nameEn, -nameBn
//   posts (count), seat-<p>-post (hidden), seat-<p>-split (checkbox)
//   seat-<p>-<c>-category (hidden), -seats, -h-<k>, -g-M, -g-F, -g-T
//   step: save, add-kind, remove-kind-<k>
// An empty number is null; the check of the admin group judges each number. Pure, and no
// 'server-only': the form checks the values in the browser with the same functions.
import { DRAFT_TEXT } from './draft-messages';
import {
  checkSentence,
  POST_ROWS_MAX,
  rowCountOf,
  type CheckError,
  type TypedRow,
} from './draft-view';

/** The most rows of the kinds on the page: 1 more than a drive can have. The check refuses it. */
export const KIND_ROWS_MAX = 21;
// The most kinds that the admin group reads.
const KINDS_READ_MAX = 40;
// Each vertical category of the 2 forms of a matrix. The admin group decides the form.
const CATEGORIES: readonly string[] = ['UR', 'SC', 'ST', 'OBC', 'OBC-A', 'OBC-B', 'EWS'];
const CELLS_MAX = 6;
const POST_CODE_MAX = 64;
export const SEAT_GENDERS = ['M', 'F', 'T'] as const;
type Gender = (typeof SEAT_GENDERS)[number];

export type SeatMatrixInput = {
  kinds: { code: string; nameEn: string; nameBn: string }[];
  posts: {
    post: string;
    split: boolean;
    cells: {
      category: string;
      seats: number | null;
      horizontal: { kind: string; seats: number | null }[];
      gender: { M: number | null; F: number | null; T: number | null } | null;
    }[];
  }[];
};

/** The matrix of a draft: 1 entry for each post, 1 cell for each category and 1 number for each kind. */
export type DraftSeatMatrix = SeatMatrixInput & { present: boolean; categories: string[] };

/** The answer of GET /admin/v1/drive-drafts/:id/seat-matrix. */
export interface DraftMatrixView {
  revision: number;
  state: 'open' | 'sent' | 'recorded' | 'discarded';
  matrix: DraftSeatMatrix;
}

interface TypedCell {
  category: string;
  seats: string;
  /** 1 text for each row of the kinds. */
  horizontal: string[];
  gender: Record<Gender, string>;
}

/** The form as typed. */
export interface SeatForm {
  step: 'save' | 'add-kind' | 'remove-kind';
  /** The index of the kind that the step removes. */
  removed: number | null;
  kinds: { code: string; nameEn: string; nameBn: string }[];
  posts: { post: string; split: boolean; cells: TypedCell[] }[];
}

type Names = readonly string[];
const id = (...parts: (string | number)[]): string => ['seat', ...parts].map(String).join('-');

/**
 * The form of the request, read only by the names of the contract. undefined: a form that the page
 * does not send (a count, a step or a hidden value that is not good, or a text with U+0000).
 */
export function seatFormOf(form: FormData): SeatForm | undefined {
  // 1 pass: get() of FormData reads the whole list each time, and a matrix has thousands of fields.
  const texts = new Map<string, string>();
  for (const [name, value] of form) {
    if (typeof value === 'string' && !texts.has(name)) texts.set(name, value);
  }
  const read: string[] = [];
  const at = (name: string): string => {
    const text = texts.get(name) ?? '';
    read.push(text);
    return text;
  };
  const kindCount = rowCountOf(at('kinds'), 0, KINDS_READ_MAX);
  const postCount = rowCountOf(at('posts'), 1, POST_ROWS_MAX);
  const step = /^(?:(save|add-kind)|remove-kind-(0|[1-9][0-9]?))$/.exec(at('step'));
  if (kindCount === undefined || postCount === undefined || step === null) return undefined;
  const removed = step[2] === undefined ? null : Number(step[2]);
  if (removed !== null && removed >= kindCount) return undefined;

  const kinds = Array.from({ length: kindCount }, (_, k) => ({
    code: at(id('kind', k, 'code')),
    nameEn: at(id('kind', k, 'nameEn')),
    nameBn: at(id('kind', k, 'nameBn')),
  }));
  const posts: SeatForm['posts'] = [];
  for (let p = 0; p < postCount; p += 1) {
    const post = at(id(p, 'post'));
    const cells: TypedCell[] = [];
    for (let c = 0; c < CELLS_MAX; c += 1) {
      const category = at(id(p, c, 'category'));
      if (category === '') break;
      if (!CATEGORIES.includes(category) || cells.some((cell) => cell.category === category)) {
        return undefined;
      }
      cells.push({
        category,
        seats: at(id(p, c, 'seats')),
        horizontal: kinds.map((_, k) => at(id(p, c, 'h', k))),
        gender: { M: at(id(p, c, 'g', 'M')), F: at(id(p, c, 'g', 'F')), T: at(id(p, c, 'g', 'T')) },
      });
    }
    if (post.trim() === '' || post.length > POST_CODE_MAX || cells.length === 0) return undefined;
    posts.push({ post, split: at(id(p, 'split')) !== '', cells });
  }
  if (read.some((text) => text.includes('\u0000'))) return undefined;
  const name = step[1] === 'add-kind' ? 'add-kind' : 'save';
  return { step: removed === null ? name : 'remove-kind', removed, kinds, posts };
}

/** The typed number: null for no text, undefined for a text that is not 1 to 7 digits 0 to 9. */
function seatNumber(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  return /^[0-9]{1,7}$/.test(trimmed) ? Number(trimmed) : undefined;
}

// A row of the kinds with no text and no seats: it is not sent.
function isEmptyKind(form: SeatForm, k: number): boolean {
  const kind = form.kinds[k];
  return (
    kind !== undefined &&
    [kind.code, kind.nameEn, kind.nameBn].every((text) => text.trim() === '') &&
    form.posts.every((post) => post.cells.every((cell) => (cell.horizontal[k] ?? '').trim() === ''))
  );
}

// The indexes of the kinds that go to the admin group.
function sentKinds(form: SeatForm): number[] {
  return form.kinds.map((_, k) => k).filter((k) => k !== form.removed && !isEmptyKind(form, k));
}

// ---- The labels. ----

const kindLabel = (k: number, name: keyof typeof DRAFT_TEXT.kindLabels): string =>
  DRAFT_TEXT.kindRow(k + 1, DRAFT_TEXT.kindLabels[name]);

/** The name of a kind in a text: the English name, the code, or its number for a new row. */
export function kindName(kind: { code: string; nameEn: string }, k: number): string {
  return kind.nameEn.trim() || kind.code.trim() || DRAFT_TEXT.kindLegend(k + 1);
}

interface CellFieldLabel {
  /** The ID and the name of the input. */
  field: string;
  /** The label in a list of errors or values: with the post. */
  label: string;
}
/** The fields of 1 category of a post, by the index of the post and of the category. */
export interface CellFields {
  seats: CellFieldLabel;
  /** 1 field for each kind. */
  horizontal: CellFieldLabel[];
  gender: Record<Gender, CellFieldLabel>;
}

/** The fields of a cell in the order of the page, with the text that each one has. */
export function cellFields(
  post: { post: string; split: boolean },
  p: number,
  c: number,
  category: string,
  kinds: SeatForm['kinds'],
): CellFields {
  const label = (text: string): string => DRAFT_TEXT.seatCell(post.post, category, text);
  const gender = (key: Gender): CellFieldLabel => ({
    field: id(p, c, 'g', key),
    label: label(DRAFT_TEXT.genderLabels[key]),
  });
  return {
    seats: { field: id(p, c, 'seats'), label: label(DRAFT_TEXT.seats) },
    horizontal: kinds.map((kind, k) => ({
      field: id(p, c, 'h', k),
      label: label(DRAFT_TEXT.seatsOf(kindName(kind, k))),
    })),
    gender: { M: gender('M'), F: gender('F'), T: gender('T') },
  };
}

// ---- The errors before the call, and the body. ----

export interface SeatError {
  /** The ID of the input, or of a section: seat-matrix, seat-kinds, seat-<p>. */
  field: string;
  label: string;
  text: string;
}

function kindErrorsOf(form: SeatForm): SeatError[] {
  const errors: SeatError[] = [];
  const texts = DRAFT_TEXT.kindErrors;
  const seen = new Set<string>();
  for (const k of sentKinds(form)) {
    const kind = form.kinds[k] ?? { code: '', nameEn: '', nameBn: '' };
    const code = kind.code.trim();
    if (code === '' || seen.has(code)) {
      errors.push({
        field: id('kind', k, 'code'),
        label: kindLabel(k, 'code'),
        text: code === '' ? texts.code : texts.double,
      });
    }
    seen.add(code);
    for (const name of ['nameEn', 'nameBn'] as const) {
      if (kind[name].trim() === '') {
        errors.push({ field: id('kind', k, name), label: kindLabel(k, name), text: texts.name });
      }
    }
  }
  return errors;
}

/**
 * 1 entry for each value that the console does not send: a kind with no code or name, a double code,
 * and a text that is not a number. A kind that the step removes has no error.
 */
export function seatFormErrors(form: SeatForm): SeatError[] {
  const errors = kindErrorsOf(form);
  const number = (at: CellFieldLabel | undefined, text: string): void => {
    if (at !== undefined && seatNumber(text) === undefined) {
      errors.push({ ...at, text: DRAFT_TEXT.formErrors.not_a_number });
    }
  };
  form.posts.forEach((post, p) => {
    post.cells.forEach((cell, c) => {
      const fields = cellFields(post, p, c, cell.category, form.kinds);
      number(fields.seats, cell.seats);
      cell.horizontal.forEach((text, k) => {
        if (k !== form.removed) number(fields.horizontal[k], text);
      });
      if (post.split) for (const key of SEAT_GENDERS) number(fields.gender[key], cell.gender[key]);
    });
  });
  return errors;
}

/** The matrix after the step, for a form with no error. */
export function seatInputOf(form: SeatForm): SeatMatrixInput {
  const sent = sentKinds(form);
  const seats = (text: string | undefined): number | null => seatNumber(text ?? '') ?? null;
  const codeOf = (k: number): string => form.kinds[k]?.code.trim() ?? '';
  return {
    kinds: sent.map((k) => ({
      code: codeOf(k),
      nameEn: form.kinds[k]?.nameEn ?? '',
      nameBn: form.kinds[k]?.nameBn ?? '',
    })),
    posts: form.posts.map(({ post, split, cells }) => ({
      post,
      split,
      cells: cells.map((cell) => ({
        category: cell.category,
        seats: seats(cell.seats),
        horizontal: sent.map((k) => ({ kind: codeOf(k), seats: seats(cell.horizontal[k]) })),
        gender: split
          ? { M: seats(cell.gender.M), F: seats(cell.gender.F), T: seats(cell.gender.T) }
          : null,
      })),
    })),
  };
}

/** The rows of the kinds after `add-kind`: 1 more than the form had. undefined: another step. */
export function kindRowsAfter(form: SeatForm): number | undefined {
  return form.step === 'add-kind' ? Math.min(form.kinds.length + 1, KIND_ROWS_MAX) : undefined;
}

/** The number of rows of the query (?rows=<n>, 1 to 21), or 0. */
export function readKindRows(params: Record<string, string | string[] | undefined>): number {
  const { rows } = params;
  return typeof rows === 'string' ? (rowCountOf(rows, 1, KIND_ROWS_MAX) ?? 0) : 0;
}

/** The stored seats of a kind in all posts: a removal takes them away. */
export function seatsOfKind(matrix: SeatMatrixInput, k: number): number {
  return matrix.posts
    .flatMap((post) => post.cells)
    .reduce((sum, cell) => sum + (cell.horizontal[k]?.seats ?? 0), 0);
}

// ---- The rows of the plain page. ----

/**
 * The rows of valuesPage: each typed field, with the value now of the draft (null: no column). The
 * codes find the value now, because the order can be another one. A kind and a post that are only in
 * the draft are at the end.
 */
export function seatRows(form: SeatForm, now: DraftSeatMatrix | null): TypedRow[] {
  const rows: TypedRow[] = [];
  const add = (label: string, typed: string, present: string | number | null | undefined): void => {
    rows.push({ label, present: now === null ? null : String(present ?? ''), typed });
  };
  const kindRows = (kind: SeatForm['kinds'][number], k: number, typed: boolean): void => {
    const stored = now?.kinds.find((entry) => entry.code.trim() === kind.code.trim());
    for (const name of ['code', 'nameEn', 'nameBn'] as const) {
      add(kindLabel(k, name), typed ? kind[name] : '', stored?.[name]);
    }
  };
  form.kinds.forEach((kind, k) => {
    kindRows(kind, k, true);
  });
  const typedCodes = new Set(form.kinds.map((kind) => kind.code.trim()));
  now?.kinds
    .filter((kind) => !typedCodes.has(kind.code.trim()))
    .forEach((kind, index) => {
      kindRows(kind, form.kinds.length + index, false);
    });

  form.posts.forEach((post, p) => {
    const stored = now?.posts.find((entry) => entry.post === post.post);
    if (post.split || stored?.split === true) {
      const yesNo = (value: boolean): string => (value ? DRAFT_TEXT.yes : DRAFT_TEXT.no);
      const label = DRAFT_TEXT.seatPost(post.post, DRAFT_TEXT.genderSplit);
      add(label, yesNo(post.split), yesNo(stored?.split === true));
    }
    post.cells.forEach((cell, c) => {
      const present = stored?.cells.find((entry) => entry.category === cell.category);
      const fields = cellFields(post, p, c, cell.category, form.kinds);
      add(fields.seats.label, cell.seats, present?.seats);
      form.kinds.forEach((kind, k) => {
        const code = kind.code.trim();
        add(
          fields.horizontal[k]?.label ?? '',
          cell.horizontal[k] ?? '',
          present?.horizontal.find((entry) => entry.kind.trim() === code)?.seats,
        );
      });
      if (post.split) {
        for (const key of SEAT_GENDERS) {
          add(fields.gender[key].label, cell.gender[key], present?.gender?.[key]);
        }
      }
    });
  });
  const typedPosts = new Set(form.posts.map((post) => post.post));
  for (const post of now?.posts ?? []) {
    if (typedPosts.has(post.post)) continue;
    for (const cell of post.cells) {
      add(DRAFT_TEXT.seatCell(post.post, cell.category, DRAFT_TEXT.seats), '', cell.seats);
    }
  }
  return rows;
}

// ---- The errors of the check. ----

const KIND_PATH = /^seatMatrix\.horizontalKinds\[(\d{1,3})\](?:\.(.+))?$/;
const POST_PATH = /^seatMatrix\.posts\[(\d{1,3})\](?:\.vertical(?:\.([A-Z-]+)(?:\.(.+))?)?)?$/;
const KIND_FIELDS: Readonly<Record<string, 'code' | 'nameEn' | 'nameBn'>> = {
  code: 'code',
  'names.en': 'nameEn',
  'names.bn': 'nameBn',
};
const HORIZONTAL = 'horizontal.';

type Place = CellFieldLabel & { order: number };

const WHOLE: Place = { field: 'seat-matrix', label: DRAFT_TEXT.seatMatrix, order: 0 };
const KIND_LIST: Place = { field: 'seat-kinds', label: DRAFT_TEXT.kindsHeading, order: 1 };

// The field of a cell that an error names: `rest` is the path after the category.
function cellPlace(matrix: DraftSeatMatrix, p: number, c: number, rest: string): CellFieldLabel {
  const post = matrix.posts[p];
  const cell = post?.cells[c];
  if (post === undefined || cell === undefined) throw new Error('cellPlace: not a cell');
  const fields = cellFields(post, p, c, cell.category, matrix.kinds);
  if (rest.startsWith(HORIZONTAL)) {
    const code = rest.slice(HORIZONTAL.length);
    const k = matrix.kinds.findIndex((kind) => kind.code === code);
    return fields.horizontal[k] ?? fields.seats;
  }
  if (post.split && (rest === 'byGender' || rest.startsWith('byGender.'))) {
    const key = SEAT_GENDERS.find((name) => rest === `byGender.${name}`) ?? 'M';
    return fields.gender[key];
  }
  return fields.seats;
}

function placeOf(error: CheckError, matrix: DraftSeatMatrix, order: Names | null): Place {
  const { path, code, params } = error;
  const postAt = (name: unknown): number => matrix.posts.findIndex((post) => post.post === name);
  const postPlace = (p: number): Place => ({
    field: id(p),
    label: DRAFT_TEXT.seatPostName(matrix.posts[p]?.post ?? ''),
    order: (p + 1) * 10_000,
  });
  if (path === 'seatMatrix.horizontalKinds') return KIND_LIST;
  const kind = KIND_PATH.exec(path);
  if (kind !== null) {
    const k = Number(kind[1]);
    const name = Object.hasOwn(KIND_FIELDS, kind[2] ?? '') ? KIND_FIELDS[kind[2] ?? ''] : 'code';
    if (k >= matrix.kinds.length || name === undefined) return KIND_LIST;
    return {
      field: id('kind', k, name),
      label: kindLabel(k, name),
      order: 10 + k * 10 + Object.values(KIND_FIELDS).indexOf(name),
    };
  }
  if (code === 'seat_post_missing') {
    const p = postAt(params.post);
    return p === -1 ? WHOLE : postPlace(p);
  }
  const post = POST_PATH.exec(path);
  // The entries of the file can have another order than the posts of the page.
  const p = post === null ? -1 : postAt(order?.[Number(post[1])]);
  if (post === null || p === -1) return WHOLE;
  const c = matrix.posts[p]?.cells.findIndex((cell) => cell.category === post[2]) ?? -1;
  const whole = postPlace(p);
  if (c === -1) return whole;
  const place = cellPlace(matrix, p, c, post[3] ?? '');
  const horizontal = /-h-(\d+)$/.exec(place.field)?.[1];
  const gender = SEAT_GENDERS.findIndex((key) => place.field.endsWith(`-g-${key}`));
  const column =
    horizontal === undefined ? (gender === -1 ? 0 : 50 + gender) : 1 + Number(horizontal);
  return { ...place, order: whole.order + 1 + c * 100 + column };
}

/**
 * The errors of the check that are of the matrix, each one 1 time, at its input or its section, in
 * the order of the page. `order`: the post of each entry of the file (`seatMatrixPosts` of the
 * draft).
 */
export function seatErrorsOf(
  errors: readonly CheckError[],
  matrix: DraftSeatMatrix,
  order: Names | null,
): SeatError[] {
  const placed = new Map<string, SeatError & { order: number }>();
  for (const error of errors) {
    if (error.source !== 'config' || !/^seatMatrix(?:\.|$)/.test(error.path)) continue;
    const text = checkSentence(error);
    const place = placeOf(error, matrix, order);
    placed.set(`${place.field} ${text}`, { ...place, text });
  }
  return [...placed.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ field, label, text }) => ({ field, label, text }));
}
