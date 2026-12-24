// The seat matrix of a drive draft (R1-108). Pure. A save has the whole matrix; the check (the
// loader) judges the numbers, so no rule of the loader is written again here.
import { GENDER_KEYS, OBC_FORM_OPTIONS, canonicalText, verticalCategoriesOf } from '@prb/drives';
import type { Json, ObcForm } from '@prb/drives';
import { treeOf } from './tree.js';

type Tree = Record<string, Json>;

/** The matrix as typed. `null`: an empty field. */
export interface SeatMatrixInput {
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
}

/**
 * The raw values of the tree; a value of a wrong type is '' or `null`. `posts` has 1 entry for each
 * root post, in that order, and each cell has 1 entry for each kind (`null`: not stored).
 */
export interface DraftSeatMatrix extends SeatMatrixInput {
  /** false: the tree has no matrix; `posts` then has 1 empty entry for each post. */
  present: boolean;
  categories: string[];
}

type PostInput = SeatMatrixInput['posts'][number];
type CellInput = PostInput['cells'][number];

function isTree(value: Json | undefined): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The own value of a key: a code of a kind can be a name of the prototype. */
function valueAt(tree: Tree, key: string): Json | undefined {
  return Object.hasOwn(tree, key) ? tree[key] : undefined;
}

function objectAt(tree: Tree, key: string): Tree {
  const value = valueAt(tree, key);
  return isTree(value) ? value : {};
}

/** The list at a key. An entry that is not an object is an empty object, so each index stays. */
function listAt(tree: Tree, key: string): Tree[] {
  const value = valueAt(tree, key);
  return Array.isArray(value) ? value.map((entry) => (isTree(entry) ? entry : {})) : [];
}

function textAt(tree: Tree, key: string): string {
  const value = valueAt(tree, key);
  return typeof value === 'string' ? value : '';
}

function numberAt(tree: Tree, key: string): number | null {
  const value = valueAt(tree, key);
  return typeof value === 'number' ? value : null;
}

/** A name as the loader accepts it: no outer space, and NFC. */
function nameText(value: string): string {
  return value.trim().normalize('NFC');
}

/** The categories of the field `category` (R5): O with no A and no B gives the single form. */
function categoriesOf(tree: Tree): string[] {
  const fields = listAt(objectAt(objectAt(tree, 'rules'), 'form'), 'fields');
  const field = fields.find((entry) => textAt(entry, 'id') === 'category') ?? {};
  const options = listAt(field, 'options').map((option) => textAt(option, 'code'));
  const has = (form: ObcForm): boolean =>
    OBC_FORM_OPTIONS[form].some((code) => options.includes(code));
  return [...verticalCategoriesOf(has('single') && !has('split') ? 'single' : 'split')];
}

/** The numbers that are not empty and not 0 (R4), as own keys. */
function filled(entries: readonly (readonly [string, number | null])[]): Tree {
  return Object.fromEntries(entries.filter(([, seats]) => seats !== null && seats !== 0));
}

/** 1 stored cell, or `null`: a kind that is not in the list, or 2 numbers for 1 kind. */
function cellTree(cell: CellInput, split: boolean, kinds: ReadonlySet<string>): Tree | null {
  const entries = cell.horizontal.map(({ kind, seats }) => [kind.trim(), seats] as const);
  if (entries.some(([kind]) => !kinds.has(kind))) {
    return null;
  }
  const horizontal = filled(entries);
  const count = Object.keys(horizontal).length;
  if (count !== entries.filter(([, seats]) => seats !== null && seats !== 0).length) {
    return null;
  }
  return {
    ...(cell.seats === null ? {} : { seats: cell.seats }),
    ...(count === 0 ? {} : { horizontal }),
    ...(split
      ? { byGender: filled(GENDER_KEYS.map((key) => [key, cell.gender?.[key] ?? null])) }
      : {}),
  };
}

/** The entries in the order of `keys`, or `null` when they are not exactly 1 for each key. */
function inOrder<T>(
  keys: readonly string[],
  entries: readonly T[],
  keyOf: (entry: T) => string,
): T[] | null {
  const byKey = new Map(entries.map((entry) => [keyOf(entry).trim(), entry]));
  const ordered = keys.flatMap((key) => byKey.get(key) ?? []);
  const exact =
    entries.length === keys.length && byKey.size === keys.length && ordered.length === keys.length;
  return exact ? ordered : null;
}

/** 1 stored entry of `seatMatrix.posts`, or `null` when its cells do not fit. */
function entryTree(
  post: PostInput,
  categories: readonly string[],
  kinds: ReadonlySet<string>,
): Tree | null {
  const ordered = inOrder(categories, post.cells, (cell) => cell.category);
  if (ordered === null) {
    return null;
  }
  const vertical: Tree = {};
  for (const cell of ordered) {
    const stored = cellTree(cell, post.split, kinds);
    if (stored === null) {
      return null;
    }
    vertical[cell.category.trim()] = stored;
  }
  return { post: post.post.trim(), vertical };
}

/**
 * The canonical text of the draft with this matrix. Each root post must have 1 entry, and each
 * entry must have the categories of the form. 1 content gives 1 text (R4).
 */
export function applySeatMatrix(
  config: string,
  input: SeatMatrixInput,
): { ok: true; config: string } | { ok: false; code: 'config_draft_invalid' } {
  const refused = { ok: false, code: 'config_draft_invalid' } as const;
  const tree = treeOf(config);
  if (tree === null) {
    return refused;
  }
  const codes = listAt(tree, 'posts').map((post) => textAt(post, 'code').trim());
  const ordered = inOrder(codes, input.posts, (post) => post.post);
  if (ordered === null || ordered.length === 0) {
    return refused;
  }
  const horizontalKinds = input.kinds.map((kind) => ({
    code: kind.code.trim(),
    names: { en: nameText(kind.nameEn), bn: nameText(kind.nameBn) },
  }));
  const kinds = new Set(horizontalKinds.map((kind) => kind.code));
  const categories = categoriesOf(tree);
  const posts: Tree[] = [];
  for (const post of ordered) {
    const entry = entryTree(post, categories, kinds);
    if (entry === null) {
      return refused;
    }
    posts.push(entry);
  }
  tree.seatMatrix = { horizontalKinds, posts };
  return { ok: true, config: canonicalText(tree) };
}

/** 1 cell of the view. `kinds`: the codes; a double code has its number only at the first one. */
function cellView(
  cell: Tree,
  category: string,
  kinds: readonly string[],
  split: boolean,
): CellInput {
  const horizontal = objectAt(cell, 'horizontal');
  const byGender = objectAt(cell, 'byGender');
  return {
    category,
    seats: numberAt(cell, 'seats'),
    horizontal: kinds.map((kind, index) => ({
      kind,
      seats: kinds.indexOf(kind) === index ? numberAt(horizontal, kind) : null,
    })),
    gender: split
      ? { M: numberAt(byGender, 'M'), F: numberAt(byGender, 'F'), T: numberAt(byGender, 'T') }
      : null,
  };
}

/**
 * The matrix of a draft for the page. Never throws, also for a draft that the loader refuses (R6).
 * An entry of `seatMatrix.posts` with no root post is not in the view: the check gives its error,
 * and the next save removes it.
 */
export function draftSeatMatrix(config: string): DraftSeatMatrix {
  const tree = treeOf(config) ?? {};
  const matrix = objectAt(tree, 'seatMatrix');
  const categories = categoriesOf(tree);
  const kinds = listAt(matrix, 'horizontalKinds').map((kind) => {
    const names = objectAt(kind, 'names');
    return {
      code: textAt(kind, 'code'),
      nameEn: textAt(names, 'en'),
      nameBn: textAt(names, 'bn'),
    };
  });
  const codes = kinds.map((kind) => kind.code);
  const entries = listAt(matrix, 'posts');
  return {
    present: Object.hasOwn(tree, 'seatMatrix'),
    categories,
    kinds,
    posts: listAt(tree, 'posts').map((root) => {
      const post = textAt(root, 'code');
      const entry = entries.find((other) => textAt(other, 'post') === post) ?? {};
      const vertical = objectAt(entry, 'vertical');
      const cells = categories.map((category) => objectAt(vertical, category));
      const split = cells.some((cell) => Object.hasOwn(cell, 'byGender'));
      return {
        post,
        split,
        cells: categories.map((category, index) =>
          cellView(cells[index] ?? {}, category, codes, split),
        ),
      };
    }),
  };
}
