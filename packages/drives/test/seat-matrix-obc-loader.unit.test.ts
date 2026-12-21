import { describe, expect, it } from 'vitest';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { edited, getAt, removeAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import {
  LSI,
  PL,
  SEAT_DRIVE,
  SI,
  pickList,
  renameCategoryField,
  sm1,
  sm1Posts,
  so1,
  sp1,
} from './support/seat-matrix.js';

type Change = (config: JsonObject) => void;

const MIXED = 'seat_obc_form_mixed';
const MISMATCH = 'seat_obc_form_mismatch';
const REFUSED = 'seat_obc_option_refused';
const SINGLE = ['UR', 'SC', 'ST', 'OBC', 'EWS'];
const SPLIT = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];

function load(copy: FileCopy): DriveConfigResult {
  return loadDriveConfig(copy.bytes, copy.path);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

function err(path: string, code: string, params: Record<string, unknown> = {}) {
  return { path, code, params };
}

/** A change that sets each path to its value. */
function set(values: Record<string, unknown>): Change {
  return (config) => {
    for (const [path, value] of Object.entries(values)) {
      setAt(config, path, value);
    }
  };
}

/** A change that removes the key at each path. */
function remove(...paths: string[]): Change {
  return (config) => {
    for (const path of paths) {
      removeAt(config, path);
    }
  };
}

/** A change that appends an entry to the list at a path. */
function append(path: string, entry: unknown): Change {
  return (config) => {
    (getAt(config, path) as unknown[]).push(entry);
  };
}

/** A change that applies each change in order. */
function both(...changes: Change[]): Change {
  return (config) => {
    for (const change of changes) {
      change(config);
    }
  };
}

/** Renames the key `from` of the node at `parent` to `to`. `to` can hold a dot or a space. */
function renameKey(parent: string, from: string, to: string): Change {
  return (config) => {
    const node = getAt(config, parent) as JsonObject;
    const value = node[from];
    Reflect.deleteProperty(node, from);
    Object.defineProperty(node, to, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
}

/** The errors in the order of the loader: by path, in UTF-16 code unit order. */
function sorted(errors: ReturnType<typeof err>[]): ReturnType<typeof err>[] {
  return [...errors].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

describe('TC-R1-89-01 the single form loads', () => {
  it('TC-R1-89-01 SO1 loads with the 5 single-form cells, frozen facts and its own hash', () => {
    const result = load(so1());
    // Owner answer Q4 of #118: SO1 has the pick-list PL.O; its rules are those of K1 with PL.O.
    const plain = load(edited(SEAT_DRIVE, pickList(PL.O)));
    const split = load(sm1());
    expect(errorsOf(result)).toStrictEqual([]);
    if (!result.ok || !plain.ok || !split.ok) {
      throw new Error('a fixture does not load');
    }
    const { posts, seatMatrix } = result.facts;
    expect(posts).toEqual(sm1Posts());
    expect(seatMatrix?.categories).toStrictEqual(SINGLE);
    expect(split.facts.seatMatrix?.categories).toStrictEqual(SPLIT);
    for (const entry of seatMatrix?.posts ?? []) {
      expect(Object.keys(entry.vertical)).toStrictEqual(SINGLE);
    }
    expect(seatMatrix?.posts[0]?.vertical.OBC).toStrictEqual({
      seats: 17,
      horizontal: { exsm: 0, cv: 0, hg_nvf: 0, msp: 1, sports: 0, others: 0 },
      byGender: null,
    });
    expect(seatMatrix?.posts[1]?.vertical.OBC).toStrictEqual({
      seats: 4,
      horizontal: { exsm: 0, cv: 0, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
      byGender: { M: 0, F: 4, T: 0 },
    });
    expect(seatMatrix?.posts[0]?.vertical.UR.seats).toBe(40);
    expect(Object.isFrozen(seatMatrix)).toBe(true);
    expect(Object.isFrozen(seatMatrix?.categories)).toBe(true);
    expect(Object.isFrozen(seatMatrix?.posts[0]?.vertical.OBC)).toBe(true);
    expect(result.rules).toEqual(plain.rules);
    expect(result.contentHash).not.toBe(split.contentHash);
    const again = loadDriveConfigText(result.canonicalText);
    expect(again.ok && again.facts).toStrictEqual(result.facts);
    expect(again.ok && again.contentHash).toBe(result.contentHash);
  });
});

describe('TC-R1-89-03 the 2 forms in 1 entry', () => {
  it.each<[string, FileCopy]>([
    ['a', so1(set({ [`${SI}.OBC-A`]: { seats: 10 } }))],
    ['b', so1(set({ [`${SI}.OBC-A`]: { seats: 10 }, [`${SI}.OBC-B`]: { seats: 7 } }))],
    ['c', so1(set({ [`${SI}.OBC-B`]: { seats: 0 } }))],
    ['d', sm1(set({ [`${SI}.OBC`]: { seats: 17 } }))],
    ['e', sm1(renameKey(SI, 'OBC-A', 'OBC'))],
  ])('TC-R1-89-03 (%s) OBC and OBC-A or OBC-B in 1 entry', (_, copy) => {
    expect(errorsOf(load(copy))).toStrictEqual([err(SI, MIXED)]);
  });
});

describe('TC-R1-89-04 the 2 forms in different entries', () => {
  const lsiSplit = { seats: 2, byGender: { F: 2 } };
  it.each<[string, FileCopy, ReturnType<typeof err>[]]>([
    [
      'a',
      so1(
        both(remove(`${LSI}.OBC`), set({ [`${LSI}.OBC-A`]: lsiSplit, [`${LSI}.OBC-B`]: lsiSplit })),
      ),
      [err(LSI, MIXED)],
    ],
    [
      'b',
      sm1(
        both(
          remove(`${LSI}.OBC-A`, `${LSI}.OBC-B`),
          set({ [`${LSI}.OBC`]: { seats: 4, byGender: { F: 4 } } }),
        ),
      ),
      [err(LSI, MIXED)],
    ],
    [
      'c',
      so1(
        both(
          append('posts', {
            code: 'hc',
            names: { en: 'Head Constable', bn: 'হেড কনস্টেবল' },
            total: 10,
          }),
          append('seatMatrix.posts', {
            post: 'hc',
            vertical: {
              UR: { seats: 4 },
              SC: { seats: 2 },
              ST: { seats: 1 },
              'OBC-A': { seats: 1 },
              'OBC-B': { seats: 1 },
              EWS: { seats: 1 },
            },
          }),
        ),
      ),
      [err('seatMatrix.posts[2].vertical', MIXED)],
    ],
  ])('TC-R1-89-04 (%s) the 2 forms in different entries', (_, copy, expected) => {
    expect(errorsOf(load(copy))).toStrictEqual(expected);
  });
});

describe('TC-R1-89-05 an incomplete form', () => {
  it.each<[string, FileCopy, ReturnType<typeof err>[]]>([
    ['a', sm1(remove(`${SI}.OBC-B`)), [err(`${SI}.OBC-B`, 'missing')]],
    ['b', sm1(remove(`${SI}.OBC-A`)), [err(`${SI}.OBC-A`, 'missing')]],
    ['c', so1(remove(`${SI}.OBC`)), [err(`${SI}.OBC`, 'missing')]],
    [
      'd',
      sm1(remove(`${SI}.OBC-A`, `${SI}.OBC-B`)),
      [err(`${SI}.OBC-A`, 'missing'), err(`${SI}.OBC-B`, 'missing')],
    ],
    [
      'e',
      sm1(remove(`${SI}.OBC-A`, `${SI}.OBC-B`, `${LSI}.OBC-A`, `${LSI}.OBC-B`)),
      [
        err(`${SI}.OBC-A`, 'missing'),
        err(`${SI}.OBC-B`, 'missing'),
        err(`${LSI}.OBC-A`, 'missing'),
        err(`${LSI}.OBC-B`, 'missing'),
      ],
    ],
  ])('TC-R1-89-05 (%s) an incomplete form and an entry with no OBC key', (_, copy, expected) => {
    expect(errorsOf(load(copy))).toStrictEqual(expected);
  });
});

describe('TC-R1-89-06 spelling variants of the key OBC', () => {
  it.each<[string, string]>([
    ['a', 'obc'],
    ['b', 'Obc'],
    ['c', 'OBC '],
    ['d', 'O.B.C.'],
    ['e', 'OBC-'],
    ['f', 'OBC_A'],
    ['g', 'ওবিসি'],
    ['h', "OBC'; DROP TABLE drive_config_version;--"],
  ])(
    'TC-R1-89-06 (%s) a spelling variant of the key OBC is an unknown key (Review Focus line 4)',
    (_, key) => {
      const result = load(so1(renameKey(SI, 'OBC', key)));
      expect(errorsOf(result)).toStrictEqual(
        sorted([err(`${SI}.OBC`, 'missing'), err(`${SI}.${key}`, 'unknown_key')]),
      );
      expect(JSON.stringify(errorsOf(result))).not.toContain(MIXED);
    },
  );
});

describe('TC-R1-89-07 the values of the cell OBC', () => {
  const at = `${SI}.OBC`;
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    // The cell of SO1 has `msp: 1`; with 0 seats it has no horizontal seat.
    ['a', set({ [at]: { seats: 0 }, 'posts[0].total': 83 }), []],
    [
      'b',
      set({
        'posts[1].total': 1_000_000,
        [`${LSI}.OBC`]: { seats: 1_000_000, byGender: { F: 1_000_000 } },
        [`${LSI}.UR`]: { seats: 0, byGender: {} },
        [`${LSI}.SC`]: { seats: 0, byGender: {} },
        [`${LSI}.ST`]: { seats: 0, byGender: {} },
        [`${LSI}.EWS`]: { seats: 0, byGender: {} },
      }),
      [],
    ],
    ['c', set({ [`${at}.seats`]: 1_000_001 }), [err(`${at}.seats`, 'invalid_value')]],
    ['d', set({ [`${at}.seats`]: -1 }), [err(`${at}.seats`, 'invalid_value')]],
    ['e', set({ [`${at}.seats`]: 16.5 }), [err(`${at}.seats`, 'invalid_value')]],
    ['f', set({ [`${at}.seats`]: '17' }), [err(`${at}.seats`, 'invalid_value')]],
    ['g', set({ [`${at}.seats`]: null }), [err(`${at}.seats`, 'invalid_value')]],
    ['h', remove(`${at}.seats`), [err(`${at}.seats`, 'missing')]],
    ['i', set({ [at]: 17 }), [err(at, 'invalid_value')]],
    ['j', set({ [at]: {} }), [err(`${at}.seats`, 'missing')]],
    ['k', set({ [at]: null }), [err(at, 'invalid_value')]],
    ['l', set({ [`${at}.reserved`]: 1 }), [err(`${at}.reserved`, 'unknown_key')]],
  ])('TC-R1-89-07 (%s) the values of the cell OBC', (_, change, expected) => {
    expect(errorsOf(load(so1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-89-08 the sum of the 5 seats of a post', () => {
  const zero = { seats: 0 };
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    [
      'a',
      set({ [`${SI}.OBC.seats`]: 18 }),
      [err(SI, 'seat_total_mismatch', { expected: 100, actual: 101 })],
    ],
    [
      'b',
      set({ [`${SI}.OBC.seats`]: 16 }),
      [err(SI, 'seat_total_mismatch', { expected: 100, actual: 99 })],
    ],
    ['c', set({ [`${SI}.OBC.seats`]: 16, [`${SI}.UR.seats`]: 41 }), []],
    [
      'd',
      set({ 'posts[1].total': 21 }),
      [err(LSI, 'seat_total_mismatch', { expected: 21, actual: 20 })],
    ],
    [
      'e',
      both(
        append('posts', { code: 'nil', names: { en: 'Nil post', bn: 'শূন্য পদ' }, total: 0 }),
        append('seatMatrix.posts', {
          post: 'nil',
          vertical: { UR: zero, SC: zero, ST: zero, OBC: zero, EWS: zero },
        }),
      ),
      [],
    ],
  ])('TC-R1-89-08 (%s) the sum of the 5 seats of a post', (_, change, expected) => {
    expect(errorsOf(load(so1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-89-09 the horizontal checks of the cell OBC', () => {
  const at = `${SI}.OBC`;
  it.each<[string, Record<string, number>, ReturnType<typeof err>[]]>([
    ['a', { msp: 17 }, []],
    [
      'b',
      { msp: 18 },
      [
        err(at, 'horizontal_sum_above_vertical', { max: 17 }),
        err(`${at}.horizontal.msp`, 'horizontal_above_vertical', { max: 17 }),
      ],
    ],
    ['c', { exsm: 10, cv: 8 }, [err(at, 'horizontal_sum_above_vertical', { max: 17 })]],
    ['d', { msp: 1, ncc: 1 }, [err(`${at}.horizontal.ncc`, 'unknown_horizontal_kind')]],
    ['e', { msp: -1 }, [err(`${at}.horizontal.msp`, 'invalid_value')]],
    ['f', { exsm: 9, cv: 8 }, []],
  ])('TC-R1-89-09 (%s) the horizontal checks of the cell OBC', (_, horizontal, expected) => {
    expect(errorsOf(load(so1(set({ [`${at}.horizontal`]: horizontal }))))).toStrictEqual(expected);
  });
});

/** Each of the 5 `si` cells of SO1 gets a split with only men. */
const siAllMen: Change = set({
  [`${SI}.UR.byGender`]: { M: 40 },
  [`${SI}.SC.byGender`]: { M: 22 },
  [`${SI}.ST.byGender`]: { M: 6 },
  [`${SI}.OBC.byGender`]: { M: 17 },
  [`${SI}.EWS.byGender`]: { M: 15 },
});

describe('TC-R1-89-10 the split by gender over the 5 cells', () => {
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    ['a', () => undefined, []],
    ['b', remove(`${LSI}.OBC.byGender`), [err(`${LSI}.OBC`, 'gender_split_partial')]],
    [
      'c',
      remove(
        `${LSI}.UR.byGender`,
        `${LSI}.SC.byGender`,
        `${LSI}.ST.byGender`,
        `${LSI}.EWS.byGender`,
      ),
      [
        err(`${LSI}.EWS`, 'gender_split_partial'),
        err(`${LSI}.SC`, 'gender_split_partial'),
        err(`${LSI}.ST`, 'gender_split_partial'),
        err(`${LSI}.UR`, 'gender_split_partial'),
      ],
    ],
    [
      'd',
      set({ [`${LSI}.OBC.byGender`]: { F: 3 } }),
      [err(`${LSI}.OBC.byGender`, 'gender_split_mismatch', { expected: 4, actual: 3 })],
    ],
    ['e', siAllMen, []],
    ['f', set({ [`${LSI}.OBC.byGender`]: { F: 2, T: 2 } }), []],
  ])(
    'TC-R1-89-10 (%s) a split by gender in each of the 5 cells or in none',
    (_, change, expected) => {
      expect(errorsOf(load(so1(change)))).toStrictEqual(expected);
    },
  );
});

describe('R1-89 fixtures of the link check', () => {
  it.each(Object.entries(PL))('R1-89 fixtures: K1 with the pick-list %s loads', (_, codes) => {
    expect(errorsOf(load(edited(SEAT_DRIVE, pickList(codes))))).toStrictEqual([]);
  });

  it('R1-89 fixtures: K1 with no field category loads', () => {
    expect(errorsOf(load(edited(SEAT_DRIVE, renameCategoryField)))).toStrictEqual([]);
  });
});

/** Each error has only the keys `path`, `code` and `params` (no value of the file). */
function expectOnlyPathCodeParams(result: DriveConfigResult): void {
  for (const error of errorsOf(result)) {
    expect(Object.keys(error as object)).toStrictEqual(['path', 'code', 'params']);
  }
}

describe('TC-R1-89-11 the single form and the category pick-list', () => {
  it.each<[string, readonly string[], ReturnType<typeof err>[]]>([
    // Owner answer Q4 of #118: the options A and B are refused with the single form.
    ['a', PL.ALL, [err('seatMatrix', REFUSED, { options: ['A', 'B'] })]],
    ['b', PL.O, []],
    ['c', PL.AB, [err('seatMatrix', MISMATCH, { options: ['O'] })]],
    ['d', PL.A, [err('seatMatrix', MISMATCH, { options: ['O'] })]],
    ['e', PL.GCT, [err('seatMatrix', MISMATCH, { options: ['O'] })]],
  ])('TC-R1-89-11 (%s) the single form needs the option O', (_, codes, expected) => {
    const result = load(so1(pickList(codes)));
    expect(errorsOf(result)).toStrictEqual(expected);
    expectOnlyPathCodeParams(result);
  });
});

describe('TC-R1-89-33 to TC-R1-89-36 the single form refuses the options A and B (owner answer Q4 of #118)', () => {
  it('TC-R1-89-33 the single form with the options A and O is refused', () => {
    const result = load(so1(pickList(PL.AO)));
    expect(errorsOf(result)).toStrictEqual([err('seatMatrix', REFUSED, { options: ['A'] })]);
    expectOnlyPathCodeParams(result);
  });

  it('TC-R1-89-34 the single form with the options B and O is refused', () => {
    const result = load(so1(pickList(PL.BO)));
    expect(errorsOf(result)).toStrictEqual([err('seatMatrix', REFUSED, { options: ['B'] })]);
    expectOnlyPathCodeParams(result);
  });

  it('TC-R1-89-35 the single form with the option O and no A or B loads', () => {
    const result = load(so1(pickList(PL.O)));
    expect(errorsOf(result)).toStrictEqual([]);
    expect(result.ok && result.facts.seatMatrix?.categories).toStrictEqual(SINGLE);
  });

  it('TC-R1-89-36 the split form with the options A, B and O loads', () => {
    const result = load(sm1(pickList(PL.ALL)));
    expect(errorsOf(result)).toStrictEqual([]);
    expect(result.ok && result.facts.seatMatrix?.categories).toStrictEqual(SPLIT);
  });
});

describe('TC-R1-89-12 the split form and the category pick-list', () => {
  const needed = [err('seatMatrix', MISMATCH, { options: ['A', 'B'] })];
  it.each<[string, readonly string[], ReturnType<typeof err>[]]>([
    ['a', PL.ALL, []],
    ['b', PL.AB, []],
    ['c', PL.O, needed],
    ['d', PL.AO, needed],
    ['e', PL.BO, needed],
    ['f', PL.GCT, needed],
  ])('TC-R1-89-12 (%s) the split form needs the options A and B', (_, codes, expected) => {
    const result = load(sm1(pickList(codes)));
    expect(errorsOf(result)).toStrictEqual(expected);
    expectOnlyPathCodeParams(result);
  });
});

describe('TC-R1-89-13 the link uses the option code', () => {
  /** A change that sets the label of the option `code` of the field `category`. */
  function label(code: string, text: { en: string; bn: string }): Change {
    return (config) => {
      const form = (config.rules as JsonObject).form as JsonObject;
      const field = (form.fields as JsonObject[]).find((entry) => entry.id === 'category');
      const option = (field?.options as JsonObject[] | undefined)?.find(
        (entry) => entry.code === code,
      );
      if (option === undefined) {
        throw new Error(`no option ${code}`);
      }
      option.label = text;
    };
  }

  it.each<[string, FileCopy, ReturnType<typeof err>[]]>([
    [
      'a',
      so1(pickList(PL.AB, [{ code: 'X', label: { en: 'OBC', bn: 'ওবিসি' } }])),
      [err('seatMatrix', MISMATCH, { options: ['O'] })],
    ],
    [
      'b',
      so1(pickList(PL.AB, [{ code: 'Q', label: { en: 'O', bn: 'ও' } }])),
      [err('seatMatrix', MISMATCH, { options: ['O'] })],
    ],
    [
      'c',
      so1(
        both(
          pickList(PL.O),
          label('O', { en: 'Other Backward Classes', bn: 'অন্যান্য অনগ্রসর শ্রেণি' }),
        ),
      ),
      [],
    ],
    [
      'd',
      sm1(
        pickList(PL.O, [
          { code: 'X', label: { en: 'OBC-A', bn: 'ওবিসি-এ' } },
          { code: 'Y', label: { en: 'OBC-B', bn: 'ওবিসি-বি' } },
        ]),
      ),
      [err('seatMatrix', MISMATCH, { options: ['A', 'B'] })],
    ],
  ])(
    'TC-R1-89-13 (%s) the link uses the option code, not the label (Review Focus line 4)',
    (_, copy, expected) => {
      const result = load(copy);
      expect(errorsOf(result)).toStrictEqual(expected);
      expectOnlyPathCodeParams(result);
    },
  );
});

describe('TC-R1-89-14 when the link check runs', () => {
  it.each<[string, FileCopy, ReturnType<typeof err>[]]>([
    ['a', sp1(pickList(PL.GCT)), []],
    ['b', edited(SEAT_DRIVE, pickList(PL.O)), []],
    ['c', so1(both(pickList(PL.AB), set({ [`${SI}.OBC-A`]: { seats: 10 } }))), [err(SI, MIXED)]],
    [
      'd',
      so1(both(pickList(PL.AB), set({ [`${SI}.OBC.seats`]: 18 }))),
      [
        err('seatMatrix', MISMATCH, { options: ['O'] }),
        err(SI, 'seat_total_mismatch', { expected: 100, actual: 101 }),
      ],
    ],
    [
      'e',
      so1(both(pickList(PL.AB), remove('posts'))),
      [err('posts', 'missing'), err('seatMatrix', MISMATCH, { options: ['O'] })],
    ],
    ['f', so1(renameCategoryField), [err('seatMatrix', MISMATCH, { options: ['O'] })]],
  ])('TC-R1-89-14 (%s) when the link check runs', (_, copy, expected) => {
    const result = load(copy);
    expect(errorsOf(result)).toStrictEqual(expected);
    expectOnlyPathCodeParams(result);
  });
});
