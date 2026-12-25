// The pure functions of the seat matrix of a draft (R1-108). No database.
import { canonicalText, loadDriveConfigText } from '@prb/drives';
import type { Json } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { applySeatMatrix, draftSeatMatrix } from '../src/draft/matrix.js';
import type { SeatMatrixInput } from '../src/draft/matrix.js';
import {
  SEAT_DRIVE,
  SM1_VIEW,
  SO1_VIEW,
  categoryPickListEdit,
  postsOnlyEdit,
  seatMatrixEdit,
  seatSingleObcEdit,
} from '../src/test-support/index.js';
import { objectOf, sourceOf } from './support/draft.js';
import type { JsonObject } from './support/trees.js';

const REFUSED = { ok: false, code: 'config_draft_invalid' };
const SPLIT = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];
const SINGLE = ['UR', 'SC', 'ST', 'OBC', 'EWS'];

/** `kp_si_2023` with no posts, with the posts only, with SM1, and with SO1 (the option O only). */
let bare: string;
let postsOnly: string;
let sm1: string;
let so1: string;

beforeAll(async () => {
  const textOf = async (edit?: (config: JsonObject) => void) =>
    (await sourceOf(SEAT_DRIVE, edit)).content;
  bare = await textOf();
  postsOnly = await textOf(postsOnlyEdit);
  sm1 = await textOf(seatMatrixEdit);
  so1 = await textOf(seatSingleObcEdit);
});

type InputPost = SeatMatrixInput['posts'][number];
type InputCell = InputPost['cells'][number];
type InputKind = SeatMatrixInput['kinds'][number];
interface CellTree extends JsonObject {
  seats?: unknown;
  horizontal?: JsonObject;
  byGender?: JsonObject;
}
interface MatrixTree {
  horizontalKinds: JsonObject[];
  posts: { post: string; vertical: Record<string, CellTree> }[];
}

/** The input of a page with each cell and each kind. `none`: the value of a kind with no seat. */
function inputOf(view: typeof SM1_VIEW, none: 0 | null = 0): SeatMatrixInput {
  const seats = (value: number): number | null => (value === 0 ? none : value);
  return {
    kinds: view.horizontalKinds.map(({ code, names }) => ({
      code,
      nameEn: names.en,
      nameBn: names.bn,
    })),
    posts: view.posts.map((entry) => ({
      post: entry.post,
      split: entry.byGender !== null,
      cells: Object.entries(entry.cells).map(([category, cell]) => ({
        category,
        seats: cell.seats,
        horizontal: view.horizontalKinds.map(({ code }) => ({
          kind: code,
          seats: seats(cell.horizontal[code] ?? 0),
        })),
        gender:
          cell.byGender === null
            ? null
            : {
                M: seats(cell.byGender.M),
                F: seats(cell.byGender.F),
                T: seats(cell.byGender.T),
              },
      })),
    })),
  };
}

function at<T>(list: readonly T[], index: number): T {
  const entry = list[index];
  if (entry === undefined) {
    throw new Error(`no entry ${String(index)}`);
  }
  return entry;
}

const cellOf = (input: SeatMatrixInput, post: number, category: string): InputCell =>
  at(
    at(input.posts, post).cells.filter((cell) => cell.category === category),
    0,
  );

/** The SM1 input after an edit. */
function edited(edit: (input: SeatMatrixInput) => void): SeatMatrixInput {
  const input = inputOf(SM1_VIEW);
  edit(input);
  return input;
}

function applied(config: string, input: SeatMatrixInput): string {
  const result = applySeatMatrix(config, input);
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result.config;
}

const matrixOf = (text: string) => objectOf(text).seatMatrix as MatrixTree;
const storedCells = (text: string, post: number) => at(matrixOf(text).posts, post).vertical;

/** The errors of the loader; `[]` for a configuration that loads. */
function errorsOf(text: string): { path: string; code: string }[] {
  const loaded = loadDriveConfigText(text);
  return loaded.ok ? [] : loaded.errors.map(({ path, code }) => ({ path, code }));
}

function changedTree(text: string, edit: (tree: JsonObject) => void): string {
  const tree = objectOf(text);
  edit(tree);
  return canonicalText(tree as Json);
}

const kind = (code: string): InputKind => ({ code, nameEn: `Kind ${code}`, nameBn: 'ধরন' });

describe('applySeatMatrix', () => {
  it('TC-R1-108-60 (pure) the values of SM1 give the text of seatMatrixEdit', () => {
    expect(applied(postsOnly, inputOf(SM1_VIEW))).toBe(sm1);
    // The same result when the draft has a matrix.
    expect(applied(sm1, inputOf(SM1_VIEW))).toBe(sm1);
    expect(errorsOf(sm1)).toStrictEqual([]);
  });

  it('TC-R1-108-60 (pure) the order of the posts and the cells, and the outer spaces', () => {
    const input = edited((value) => {
      value.posts.reverse();
      for (const post of value.posts) {
        post.post = ` ${post.post} `;
        post.cells.reverse();
        for (const cell of post.cells) {
          cell.category = `${cell.category} `;
          for (const entry of cell.horizontal) {
            entry.kind = ` ${entry.kind}`;
          }
        }
      }
      for (const entry of value.kinds) {
        entry.code = ` ${entry.code} `;
        entry.nameEn = ` ${entry.nameEn} `;
        entry.nameBn = ` ${entry.nameBn.normalize('NFD')} `;
      }
    });
    expect(applied(postsOnly, input)).toBe(sm1);
  });

  it('TC-R1-108-99 (pure) 0 and an empty value give the same text', () => {
    expect(applied(postsOnly, inputOf(SM1_VIEW, null))).toBe(sm1);
    expect(applied(postsOnly, inputOf(SM1_VIEW, 0))).toBe(sm1);
    // A cell with no list of kinds is the same too.
    const short = edited((input) => {
      cellOf(input, 0, 'ST').horizontal = [];
    });
    expect(applied(postsOnly, short)).toBe(sm1);
  });

  it('TC-R1-108-99 (pure) a post with a split has byGender in each cell, with no zero key', () => {
    const input = edited((value) => {
      const post = at(value.posts, 0);
      post.split = true;
      for (const cell of post.cells) {
        cell.gender = { M: cell.seats, F: 0, T: null };
      }
      cellOf(value, 1, 'SC').gender = { M: 4, F: 0, T: 0 };
      // EWS has 0 seats: its 3 seats go to UR.
      Object.assign(cellOf(value, 1, 'EWS'), { seats: 0, gender: { M: 0, F: 0, T: 0 } });
      Object.assign(cellOf(value, 1, 'UR'), { seats: 11, gender: { M: 1, F: 8, T: 2 } });
    });
    const text = applied(postsOnly, input);
    const byGender = (post: number) =>
      Object.fromEntries(
        Object.entries(storedCells(text, post)).map(([category, cell]) => [
          category,
          cell.byGender,
        ]),
      );
    expect(byGender(0)).toStrictEqual({
      UR: { M: 40 },
      SC: { M: 22 },
      ST: { M: 6 },
      'OBC-A': { M: 10 },
      'OBC-B': { M: 7 },
      EWS: { M: 15 },
    });
    expect(byGender(1)).toStrictEqual({
      UR: { M: 1, F: 8, T: 2 },
      SC: { M: 4 },
      ST: { F: 1 },
      'OBC-A': { F: 2 },
      'OBC-B': { F: 2 },
      EWS: {},
    });
    expect(errorsOf(text)).toStrictEqual([]);
  });

  it('TC-R1-108-99 (pure) no split removes the gender numbers; a split with none is stored', () => {
    const noSplit = edited((input) => {
      at(input.posts, 1).split = false;
    });
    const cells = Object.values(storedCells(applied(postsOnly, noSplit), 1));
    expect(cells.some((cell) => Object.hasOwn(cell, 'byGender'))).toBe(false);
    const empty = edited((input) => {
      cellOf(input, 1, 'UR').gender = null;
    });
    const text = applied(postsOnly, empty);
    expect(storedCells(text, 1).UR?.byGender).toStrictEqual({});
    expect(errorsOf(text)).toStrictEqual([
      { path: 'seatMatrix.posts[1].vertical.UR.byGender', code: 'gender_split_mismatch' },
    ]);
  });

  it('TC-R1-108-61 (pure) an empty cell has no seats: the check gives missing', () => {
    const text = applied(
      postsOnly,
      edited((input) => {
        cellOf(input, 0, 'ST').seats = null;
      }),
    );
    expect(storedCells(text, 0).ST).toStrictEqual({});
    expect(errorsOf(text)).toStrictEqual([
      { path: 'seatMatrix.posts[0].vertical.ST.seats', code: 'missing' },
    ]);
  });

  it.each([-1, 1.5, 1_000_001])('TC-R1-108-61 (pure) %s is stored for the check', (seats) => {
    const text = applied(
      postsOnly,
      edited((input) => {
        cellOf(input, 0, 'ST').seats = seats;
      }),
    );
    expect(storedCells(text, 0).ST).toStrictEqual({ seats });
    expect(errorsOf(text)).toStrictEqual([
      { path: 'seatMatrix.posts[0].vertical.ST.seats', code: 'invalid_value' },
    ]);
  });

  it('TC-R1-108-62 (pure) the options of the form decide the categories', () => {
    expect(draftSeatMatrix(postsOnly).categories).toStrictEqual(SPLIT);
    expect(draftSeatMatrix(so1).categories).toStrictEqual(SINGLE);
    expect(applied(so1, inputOf(SO1_VIEW))).toBe(so1);
    // The form with O only refuses the cells of the split form, and the other way.
    expect(applySeatMatrix(so1, inputOf(SM1_VIEW))).toStrictEqual(REFUSED);
    expect(applySeatMatrix(postsOnly, inputOf(SO1_VIEW))).toStrictEqual(REFUSED);
  });

  it('TC-R1-108-62 (pure) the form with other options', () => {
    const withOptions = (codes: string[]) =>
      draftSeatMatrix(changedTree(postsOnly, categoryPickListEdit(codes))).categories;
    expect(withOptions(['G', 'A', 'B', 'O'])).toStrictEqual(SPLIT);
    expect(withOptions(['G', 'O'])).toStrictEqual(SINGLE);
    // 1 of the 2 options with O, and no option of OBC: the split form.
    expect(withOptions(['G', 'A', 'O'])).toStrictEqual(SPLIT);
    expect(withOptions(['G'])).toStrictEqual(SPLIT);
  });

  const wrong: [string, (input: SeatMatrixInput) => void][] = [
    ['a missing category', (input) => at(input.posts, 0).cells.pop()],
    [
      'a category 2 times',
      (input) => {
        cellOf(input, 0, 'EWS').category = 'UR';
      },
    ],
    [
      'a category more',
      (input) => {
        const { cells } = at(input.posts, 0);
        cells.push({ ...at(cells, 0), category: 'OBC' });
      },
    ],
    [
      'an unknown category',
      (input) => {
        cellOf(input, 0, 'EWS').category = '__proto__';
      },
    ],
    [
      'an unknown post',
      (input) => {
        at(input.posts, 1).post = 'asi';
      },
    ],
    ['a missing post', (input) => input.posts.pop()],
    ['no post', (input) => input.posts.splice(0)],
    [
      'a post 2 times',
      (input) => {
        at(input.posts, 1).post = 'si';
      },
    ],
    ['a post more', (input) => input.posts.push({ ...at(input.posts, 0) })],
  ];
  it.each(wrong)('TC-R1-108-62 (pure) %s is refused', (_name, edit) => {
    expect(applySeatMatrix(postsOnly, edited(edit))).toStrictEqual(REFUSED);
  });

  it('TC-R1-108-62 (pure) a draft with no posts, and a text that is not an object', () => {
    expect(applySeatMatrix(bare, { kinds: [], posts: [] })).toStrictEqual(REFUSED);
    for (const text of ['', '[]', 'null', '5']) {
      expect(applySeatMatrix(text, inputOf(SM1_VIEW)), text).toStrictEqual(REFUSED);
    }
  });

  it('TC-R1-108-63 (pure) 20 kinds pass; 21 kinds are stored and the check refuses them', () => {
    const withKinds = (count: number) =>
      applied(
        postsOnly,
        edited((input) => {
          while (input.kinds.length < count) {
            input.kinds.push(kind(`k${String(input.kinds.length)}`));
          }
        }),
      );
    expect(errorsOf(withKinds(20))).toStrictEqual([]);
    const text = withKinds(21);
    expect(matrixOf(text).horizontalKinds).toHaveLength(21);
    expect(errorsOf(text)).toStrictEqual([
      { path: 'seatMatrix.horizontalKinds', code: 'invalid_value' },
    ]);
  });

  it('TC-R1-108-63 (pure) a cell with an unknown kind is refused', () => {
    const removed = edited((input) => {
      input.kinds = input.kinds.filter(({ code }) => code !== 'msp');
    });
    expect(applySeatMatrix(postsOnly, removed)).toStrictEqual(REFUSED);
    // Also when the cell has no seat of the kind.
    for (const post of removed.posts) {
      for (const cell of post.cells) {
        cell.horizontal = cell.horizontal.filter(({ kind: code }) => code !== 'msp');
      }
    }
    const text = applied(postsOnly, removed);
    expect(errorsOf(text)).toStrictEqual([]);
    expect(storedCells(text, 0)['OBC-A']).toStrictEqual({ seats: 10 });
    cellOf(removed, 0, 'UR').horizontal.push({ kind: 'msp', seats: 0 });
    expect(applySeatMatrix(postsOnly, removed)).toStrictEqual(REFUSED);
  });

  it('TC-R1-108-63 (pure) a double code and an empty name are stored for the check', () => {
    const input = edited((value) => {
      value.kinds.push(kind('msp'), { ...kind('dff'), nameBn: '' });
      for (const post of value.posts) {
        for (const cell of post.cells) {
          cell.horizontal.push({ kind: 'msp', seats: null }, { kind: 'dff', seats: 0 });
        }
      }
    });
    const text = applied(postsOnly, input);
    expect(storedCells(text, 0)['OBC-A']?.horizontal).toStrictEqual({ msp: 1 });
    expect(errorsOf(text).map(({ path }) => path)).toStrictEqual([
      'seatMatrix.horizontalKinds[6].code',
      'seatMatrix.horizontalKinds[7].names.bn',
    ]);
    // 2 numbers for 1 kind of a cell: the second one cannot be stored.
    cellOf(input, 0, 'OBC-A').horizontal.push({ kind: 'msp', seats: 1 });
    expect(applySeatMatrix(postsOnly, input)).toStrictEqual(REFUSED);
  });

  it('TC-R1-108-63 (pure) a code that is a name of the prototype is only data', () => {
    const input = edited((value) => {
      value.kinds.push(kind('__proto__'));
      cellOf(value, 0, 'ST').horizontal.push({ kind: '__proto__', seats: 2 });
    });
    const text = applied(postsOnly, input);
    expect(text).toContain('"ST":{"horizontal":{"__proto__":2},"seats":6}');
    const view = draftSeatMatrix(text);
    expect(cellOf(view, 0, 'ST').horizontal.at(-1)).toStrictEqual({ kind: '__proto__', seats: 2 });
    expect(cellOf(view, 0, 'UR').horizontal.at(-1)).toStrictEqual({
      kind: '__proto__',
      seats: null,
    });
  });
});

describe('draftSeatMatrix', () => {
  /** The view of an input: a number of a kind or a gender that is not stored is `null`. */
  const viewOf = (view: typeof SM1_VIEW, categories: string[]) => ({
    present: true,
    categories,
    ...inputOf(view, null),
  });

  it('TC-R1-108-100 (pure) the stored matrix, and a save of the view changes nothing', () => {
    expect(draftSeatMatrix(sm1)).toStrictEqual(viewOf(SM1_VIEW, SPLIT));
    expect(draftSeatMatrix(so1)).toStrictEqual(viewOf(SO1_VIEW, SINGLE));
    expect(applied(sm1, draftSeatMatrix(sm1))).toBe(sm1);
  });

  it('TC-R1-108-100 (pure) no matrix: 1 empty entry for each post', () => {
    const cells = SPLIT.map((category) => ({
      category,
      seats: null,
      horizontal: [],
      gender: null,
    }));
    expect(draftSeatMatrix(postsOnly)).toStrictEqual({
      present: false,
      categories: SPLIT,
      kinds: [],
      posts: [
        { post: 'si', split: false, cells },
        { post: 'lsi', split: false, cells },
      ],
    });
    const none = { present: false, categories: SPLIT, kinds: [], posts: [] };
    expect(draftSeatMatrix(bare)).toStrictEqual(none);
    expect(draftSeatMatrix('no JSON')).toStrictEqual(none);
  });

  it('TC-R1-108-100 (pure) wrong values stay visible or are null', () => {
    const text = changedTree(sm1, (tree) => {
      // An error in another part of the draft hides nothing.
      tree.opensAt = 5;
      const { horizontalKinds, posts } = tree.seatMatrix as MatrixTree;
      Object.assign(at(horizontalKinds, 0), { code: 7, names: { en: 'Ex-servicemen' } });
      const { vertical } = at(posts, 0);
      Object.assign(vertical, {
        UR: { ...vertical.UR, seats: 39 },
        SC: { seats: '22', horizontal: { cv: '2' } },
        ST: {},
        EWS: 'x',
      });
    });
    expect(loadDriveConfigText(text).ok).toBe(false);
    const view = draftSeatMatrix(text);
    expect(at(view.kinds, 0)).toStrictEqual({ code: '', nameEn: 'Ex-servicemen', nameBn: '' });
    expect(cellOf(view, 0, 'UR').seats).toBe(39);
    expect(cellOf(view, 0, 'UR').horizontal[1]).toStrictEqual({ kind: 'cv', seats: 4 });
    expect(cellOf(view, 0, 'SC').seats).toBeNull();
    expect(cellOf(view, 0, 'SC').horizontal[1]).toStrictEqual({ kind: 'cv', seats: null });
    expect(cellOf(view, 0, 'ST').seats).toBeNull();
    expect(cellOf(view, 0, 'EWS').seats).toBeNull();
    expect(cellOf(view, 0, 'OBC-A').seats).toBe(10);
    expect(cellOf(view, 1, 'UR').gender).toStrictEqual({ M: null, F: 8, T: null });
  });

  it('TC-R1-108-100 (pure) a matrix with the wrong form has the categories of the form', () => {
    const text = changedTree(so1, (tree) => {
      tree.seatMatrix = objectOf(sm1).seatMatrix;
    });
    const view = draftSeatMatrix(text);
    expect(view.categories).toStrictEqual(SINGLE);
    expect(at(view.posts, 0).cells.map(({ category, seats }) => [category, seats])).toStrictEqual([
      ['UR', 40],
      ['SC', 22],
      ['ST', 6],
      ['OBC', null],
      ['EWS', 15],
    ]);
  });

  it('TC-R1-108-100 (pure) 1 entry for each root post, so the view can always be saved', () => {
    const text = changedTree(sm1, (tree) => {
      (tree.posts as JsonObject[]).unshift({
        code: 'asi',
        names: { en: 'ASI', bn: 'এএসআই' },
        total: 1,
      });
      const { posts } = tree.seatMatrix as MatrixTree;
      at(posts, 1).post = 'gone';
    });
    const view = draftSeatMatrix(text);
    expect(
      view.posts.map(({ post, split, cells }) => [post, split, cells[0]?.seats]),
    ).toStrictEqual([
      ['asi', false, null],
      ['si', false, 40],
      ['lsi', false, null],
    ]);
    expect(applySeatMatrix(text, view).ok).toBe(true);
  });

  it('TC-R1-108-100 (pure) a double kind has its number only at the first entry', () => {
    const text = changedTree(sm1, (tree) => {
      const { horizontalKinds } = tree.seatMatrix as MatrixTree;
      horizontalKinds.push({ ...at(horizontalKinds, 3) });
    });
    const view = draftSeatMatrix(text);
    const msp = cellOf(view, 0, 'OBC-A').horizontal.filter((entry) => entry.kind === 'msp');
    expect(msp).toStrictEqual([
      { kind: 'msp', seats: 1 },
      { kind: 'msp', seats: null },
    ]);
    expect(applied(text, view)).toBe(text);
  });

  it('TC-R1-108-100 (pure) 200 random trees give no throw', () => {
    // A fixed sequence, so a failure comes back in the next run.
    let state = 108;
    const next = (max: number): number => {
      state = (state * 48_271) % 2_147_483_647;
      return state % max;
    };
    const values: Json[] = [null, true, 0, -1, 1.5, '', 'si', '__proto__', [], {}, [null], [[]]];
    const spoil = (value: Json, one: number): Json => {
      if (next(one) === 0) {
        return structuredClone(at(values, next(values.length)));
      }
      if (Array.isArray(value)) {
        return value.map((entry) => spoil(entry, one));
      }
      return typeof value === 'object' && value !== null
        ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, spoil(entry, one)]))
        : value;
    };
    for (let run = 0; run < 200; run += 1) {
      const text = JSON.stringify(spoil(JSON.parse(sm1) as Json, 4 + (run % 60)));
      const view = draftSeatMatrix(text);
      expect([SPLIT, SINGLE], text).toContainEqual(view.categories);
      for (const post of view.posts) {
        expect(
          post.cells.map((cell) => cell.category),
          text,
        ).toStrictEqual(view.categories);
      }
      expect(() => applySeatMatrix(text, view), text).not.toThrow();
    }
  });
});
