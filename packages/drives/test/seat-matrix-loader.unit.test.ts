import { describe, expect, it } from 'vitest';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { getAt, removeAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { driveBytes, drivePath, driveText } from './support/files.js';
import {
  BENGALI,
  LSI,
  SI,
  k1,
  numbered,
  sm1,
  sm1Kinds,
  sm1Posts,
  sp1,
} from './support/seat-matrix.js';

type Change = (config: JsonObject) => void;

const CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];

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

/** A change that removes the key at a path. */
function remove(path: string): Change {
  return (config) => {
    removeAt(config, path);
  };
}

/** A change that renames the key `from` of the node at `parent` to `to` (same value). */
function rename(parent: string, from: string, to: string): Change {
  return (config) => {
    const node = getAt(config, parent) as JsonObject;
    const value = node[from];
    removeAt(config, `${parent}.${from}`);
    setAt(config, `${parent}.${to}`, value);
  };
}

/** A change that appends an entry to the list at a path. */
function append(path: string, entry: unknown): Change {
  return (config) => {
    (getAt(config, path) as unknown[]).push(entry);
  };
}

function post(code: string, total = 1): JsonObject {
  return { code, names: { en: `Post ${code}`, bn: BENGALI.post }, total };
}

function kind(code: string, en = `Kind ${code}`, bn: string = BENGALI.kind): JsonObject {
  return { code, names: { en, bn } };
}

/** Removes `horizontal` from each cell of SM1. */
function noHorizontal(config: JsonObject): void {
  for (const entry of [SI, LSI]) {
    for (const category of ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS']) {
      const cell = getAt(config, `${entry}.${category}`) as JsonObject;
      if (Object.hasOwn(cell, 'horizontal')) {
        removeAt(config, `${entry}.${category}.horizontal`);
      }
    }
  }
}

const NOT_NFC_SPORTS = BENGALI.sports.replace('য়', 'য়');

describe('R1-11 fixtures', () => {
  it('the Bengali texts of the fixtures are NFC', () => {
    for (const text of Object.values(BENGALI)) {
      expect(text.normalize('NFC')).toBe(text);
    }
    expect(NOT_NFC_SPORTS).not.toBe(BENGALI.sports);
    expect(NOT_NFC_SPORTS.normalize('NFC')).toBe(BENGALI.sports);
  });
});

describe('TC-R1-11-01 a file with posts and a seat matrix loads', () => {
  it('TC-R1-11-01 SM1 loads with frozen facts, the rules of K1 and its own hash', () => {
    const result = load(sm1());
    const plain = load(k1());
    expect(errorsOf(result)).toStrictEqual([]);
    expect(errorsOf(plain)).toStrictEqual([]);
    if (!result.ok || !plain.ok) {
      return;
    }
    const { posts, seatMatrix } = result.facts;
    expect(posts).toEqual(sm1Posts());
    expect(seatMatrix?.horizontalKinds).toEqual(sm1Kinds());
    expect(seatMatrix?.posts[0]?.vertical.UR).toStrictEqual({
      seats: 40,
      horizontal: { exsm: 2, cv: 4, hg_nvf: 2, msp: 0, sports: 1, others: 0 },
      byGender: null,
    });
    expect(seatMatrix?.posts[1]?.vertical.UR).toStrictEqual({
      seats: 8,
      horizontal: { exsm: 0, cv: 1, hg_nvf: 0, msp: 0, sports: 0, others: 0 },
      byGender: { M: 0, F: 8, T: 0 },
    });
    expect(seatMatrix?.posts.map((entry) => entry.post)).toEqual(['si', 'lsi']);
    expect(Object.keys(seatMatrix?.posts[0]?.vertical ?? {})).toEqual([
      'UR',
      'SC',
      'ST',
      'OBC-A',
      'OBC-B',
      'EWS',
    ]);
    expect(Object.isFrozen(posts)).toBe(true);
    expect(Object.isFrozen(seatMatrix)).toBe(true);
    expect(Object.isFrozen(seatMatrix?.posts[0]?.vertical.UR)).toBe(true);
    expect(Object.isFrozen(seatMatrix?.posts[0]?.vertical.UR.horizontal)).toBe(true);
    expect(result.rules).toEqual(plain.rules);
    expect(result.contentHash).not.toBe(plain.contentHash);
    const again = loadDriveConfigText(result.canonicalText);
    expect(errorsOf(again)).toStrictEqual([]);
    expect(again.ok && again.facts).toStrictEqual(result.facts);
    expect(again.ok && again.contentHash).toBe(result.contentHash);
  });
});

describe('TC-R1-11-02 posts without a seat matrix', () => {
  it('TC-R1-11-02 (load) SP1 loads with 2 posts and no seat matrix', () => {
    const result = load(sp1());
    expect(errorsOf(result)).toStrictEqual([]);
    expect(result.ok && result.facts.posts).toEqual(sm1Posts());
    expect(result.ok && result.facts.seatMatrix).toBeNull();
  });
});

describe('TC-R1-11-03 a seat matrix needs posts', () => {
  it('TC-R1-11-03 SM1 without root posts gives missing at posts only', () => {
    expect(errorsOf(load(sm1(remove('posts'))))).toStrictEqual([err('posts', 'missing')]);
  });
});

describe('TC-R1-11-04 posts has 1 to 50 entries', () => {
  const fifty = Array.from({ length: 50 }, (_, index) => post(numbered('p', index + 1)));
  const fiftyOne = Array.from({ length: 51 }, (_, index) => post(numbered('p', index + 1)));
  it.each([
    ['a', [sm1Posts()[0]]],
    ['b', fifty],
  ])('TC-R1-11-04 (%s) is valid', (_, posts) => {
    expect(errorsOf(load(sp1(set({ posts }))))).toStrictEqual([]);
  });
  it.each([
    ['c', []],
    ['d', fiftyOne],
    ['e', {}],
    ['f', 'si'],
    ['g', null],
  ])('TC-R1-11-04 (%s) gives invalid_value at posts', (_, posts) => {
    expect(errorsOf(load(sp1(set({ posts }))))).toStrictEqual([err('posts', 'invalid_value')]);
  });
});

describe('TC-R1-11-05 the code of a post', () => {
  const thirtyTwo = 'a1234567890123456789012345678901';
  it.each([
    ['a', 'S'],
    ['b', thirtyTwo],
  ])('TC-R1-11-05 (%s) is valid', (_, code) => {
    expect(thirtyTwo).toHaveLength(32);
    expect(errorsOf(load(sp1(set({ 'posts[0].code': code }))))).toStrictEqual([]);
  });
  it.each([
    ['c', `${thirtyTwo}2`],
    ['d', ''],
    ['e', 'si-1'],
    ['f', 'si 1'],
    ['g', 'সাব'],
    ['h', "x'; DROP TABLE drive_config_version;--"],
    ['i', 42],
  ])('TC-R1-11-05 (%s) gives invalid_value with no value in the error', (_, code) => {
    const errors = errorsOf(load(sp1(set({ 'posts[0].code': code }))));
    expect(errors).toStrictEqual([err('posts[0].code', 'invalid_value')]);
    expect(JSON.stringify(errors)).not.toContain('DROP');
  });
  it('TC-R1-11-05 (j) no code gives missing', () => {
    expect(errorsOf(load(sp1(remove('posts[0].code'))))).toStrictEqual([
      err('posts[0].code', 'missing'),
    ]);
  });
});

describe('TC-R1-11-05 (__proto__) the post code __proto__ is data only', () => {
  it('TC-R1-11-05 (__proto__) a root post with the code __proto__ and its entry load', () => {
    const copy = sm1(
      set({ 'posts[0].code': '__proto__', 'seatMatrix.posts[0].post': '__proto__' }),
    );
    expect(new TextDecoder().decode(copy.bytes)).toContain('"code": "__proto__"');
    const result = load(copy);
    expect(errorsOf(result)).toStrictEqual([]);
    expect(result.ok ? result.facts.posts?.map((entry) => entry.code) : []).toStrictEqual([
      '__proto__',
      'lsi',
    ]);
    expect(result.ok ? result.facts.seatMatrix?.posts[0]?.post : undefined).toBe('__proto__');
  });
  it('TC-R1-11-05 (__proto__) 2 root posts __proto__ give duplicate_code', () => {
    const change: Change = (config) => {
      append('posts', post('__proto__', 0))(config);
      append('posts', post('__proto__', 0))(config);
    };
    expect(errorsOf(load(sp1(change)))).toStrictEqual([err('posts[3].code', 'duplicate_code')]);
  });
});

describe('TC-R1-11-06 post codes are unique, exact match', () => {
  it('TC-R1-11-06 (a) the later entry of 2 same codes gives duplicate_code', () => {
    const change = append('posts', { ...post('si', 5) });
    expect(errorsOf(load(sp1(change)))).toStrictEqual([err('posts[2].code', 'duplicate_code')]);
  });
  it('TC-R1-11-06 (b) si and SI are 2 codes', () => {
    expect(errorsOf(load(sp1(set({ 'posts[1].code': 'SI' }))))).toStrictEqual([]);
  });
});

describe('TC-R1-11-07 the total of a post', () => {
  it.each([
    ['a', 0],
    ['b', 1_000_000],
  ])('TC-R1-11-07 (%s) is valid', (_, total) => {
    expect(errorsOf(load(sp1(set({ 'posts[0].total': total }))))).toStrictEqual([]);
  });
  it.each([
    ['c', 1_000_001],
    ['d', -1],
    ['e', 1.5],
    ['f', '100'],
    ['g', null],
    ['h', true],
  ])('TC-R1-11-07 (%s) gives invalid_value', (_, total) => {
    expect(errorsOf(load(sp1(set({ 'posts[0].total': total }))))).toStrictEqual([
      err('posts[0].total', 'invalid_value'),
    ]);
  });
  it('TC-R1-11-07 (i) no total gives missing', () => {
    expect(errorsOf(load(sp1(remove('posts[0].total'))))).toStrictEqual([
      err('posts[0].total', 'missing'),
    ]);
  });
});

describe('TC-R1-11-08 the names of a post (Review Focus line 4)', () => {
  it('TC-R1-11-08 (a) 200 Bengali code points are valid and do not change', () => {
    const bn = 'স'.repeat(200);
    const result = load(sp1(set({ 'posts[0].names.bn': bn })));
    expect(errorsOf(result)).toStrictEqual([]);
    const loaded = result.ok ? (result.facts.posts?.[0]?.names.bn ?? '') : '';
    expect(Array.from(loaded)).toHaveLength(200);
    expect(loaded).toBe(bn);
  });
  it.each<[string, Change, ReturnType<typeof err>]>([
    [
      'b',
      set({ 'posts[0].names.bn': 'স'.repeat(201) }),
      err('posts[0].names.bn', 'too_long', { max: 200 }),
    ],
    ['c', set({ 'posts[0].names.en': '' }), err('posts[0].names.en', 'missing_label')],
    [
      'd',
      set({ 'posts[0].names.en': ' Sub-Inspector' }),
      err('posts[0].names.en', 'invalid_value'),
    ],
    ['e', remove('posts[0].names.bn'), err('posts[0].names.bn', 'missing')],
    ['f', set({ 'posts[0].names.hi': 'x' }), err('posts[0].names.hi', 'unknown_key')],
    ['g', set({ 'posts[0].names.bn': NOT_NFC_SPORTS }), err('posts[0].names.bn', 'not_nfc')],
    ['h', set({ 'posts[0].names': 'Sub-Inspector' }), err('posts[0].names', 'invalid_value')],
    ['i', remove('posts[0].names'), err('posts[0].names', 'missing')],
  ])('TC-R1-11-08 (%s) gives exactly 1 error', (_, change, expected) => {
    expect(errorsOf(load(sp1(change)))).toStrictEqual([expected]);
  });
});

describe('TC-R1-11-09 a post entry has only code, names, total', () => {
  it.each<[string, Change, ReturnType<typeof err>]>([
    ['a', set({ 'posts[0].colour': 'red' }), err('posts[0].colour', 'unknown_key')],
    ['b', set({ 'posts[1]': 'lsi' }), err('posts[1]', 'invalid_value')],
    ['c', set({ 'posts[0].seats': 100 }), err('posts[0].seats', 'unknown_key')],
  ])('TC-R1-11-09 (%s)', (_, change, expected) => {
    expect(errorsOf(load(sp1(change)))).toStrictEqual([expected]);
  });
});

describe('TC-R1-11-10 the format of seatMatrix', () => {
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    ['a', set({ seatMatrix: [] }), [err('seatMatrix', 'invalid_value')]],
    ['b', remove('seatMatrix.horizontalKinds'), [err('seatMatrix.horizontalKinds', 'missing')]],
    ['c', remove('seatMatrix.posts'), [err('seatMatrix.posts', 'missing')]],
    ['d', set({ 'seatMatrix.notes': 'x' }), [err('seatMatrix.notes', 'unknown_key')]],
    ['e', set({ 'seatMatrix.posts': [] }), [err('seatMatrix.posts', 'invalid_value')]],
    [
      'f',
      set({ 'seatMatrix.posts[0]': 'si' }),
      [
        err('seatMatrix.posts', 'seat_post_missing', { post: 'si' }),
        err('seatMatrix.posts[0]', 'invalid_value'),
      ],
    ],
    [
      'g',
      set({ 'seatMatrix.posts[0].vertical': [] }),
      [err('seatMatrix.posts[0].vertical', 'invalid_value')],
    ],
    [
      'h',
      set({ 'seatMatrix.posts[0].extra': 1 }),
      [err('seatMatrix.posts[0].extra', 'unknown_key')],
    ],
  ])('TC-R1-11-10 (%s)', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-11-11 the horizontal kinds are data (Review Focus line 4)', () => {
  const twenty = Array.from({ length: 20 }, (_, index) => kind(numbered('k', index + 1)));
  const twentyOne = Array.from({ length: 21 }, (_, index) => kind(numbered('k', index + 1)));
  it.each<[string, Change]>([
    [
      'a',
      (config) => {
        setAt(config, 'seatMatrix.horizontalKinds', []);
        noHorizontal(config);
      },
    ],
    [
      'b',
      (config) => {
        setAt(config, 'seatMatrix.horizontalKinds', twenty);
        noHorizontal(config);
      },
    ],
    [
      'g',
      (config) => {
        append(
          'seatMatrix.horizontalKinds',
          kind('wb_ncc_2024', 'NCC cadets', 'এনসিসি ক্যাডেট'),
        )(config);
        setAt(config, `${SI}.UR.horizontal.wb_ncc_2024`, 1);
      },
    ],
    ['h', append('seatMatrix.horizontalKinds', kind('EXEC_sp_executesql'))],
  ])('TC-R1-11-11 (%s) is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
  it.each<[string, Change, ReturnType<typeof err>]>([
    [
      'c',
      set({ 'seatMatrix.horizontalKinds': twentyOne }),
      err('seatMatrix.horizontalKinds', 'invalid_value'),
    ],
    [
      'd',
      append('seatMatrix.horizontalKinds', kind('exsm', 'Ex-servicemen 2', 'প্রাক্তন সৈনিক ২')),
      err('seatMatrix.horizontalKinds[6].code', 'duplicate_code'),
    ],
    [
      'e',
      append('seatMatrix.horizontalKinds', kind('ex-sm')),
      err('seatMatrix.horizontalKinds[6].code', 'invalid_value'),
    ],
    [
      'f',
      append('seatMatrix.horizontalKinds', kind('ncc', 'NCC', '')),
      err('seatMatrix.horizontalKinds[6].names.bn', 'missing_label'),
    ],
  ])('TC-R1-11-11 (%s) gives exactly 1 error', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([expected]);
  });
  it('TC-R1-11-11 (own key) the kind code __proto__ is an own key of the cell', () => {
    const copy = sm1((config) => {
      append('seatMatrix.horizontalKinds', kind('__proto__'))(config);
      setAt(config, `${SI}.UR.horizontal.__proto__`, 1);
    });
    expect(new TextDecoder().decode(copy.bytes)).toContain('"__proto__": 1');
    const result = load(copy);
    expect(errorsOf(result)).toStrictEqual([]);
    const cell = result.ok ? result.facts.seatMatrix?.posts[0]?.vertical.UR : undefined;
    expect(cell !== undefined && Object.hasOwn(cell.horizontal, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(cell?.horizontal, '__proto__')?.value).toBe(1);
  });
});

describe('TC-R1-11-12 to TC-R1-11-14 the posts of the seat matrix match the root posts', () => {
  it('TC-R1-11-12 an entry with a post that is not a root post', () => {
    expect(errorsOf(load(sm1(set({ 'seatMatrix.posts[1].post': 'sergeant' }))))).toStrictEqual([
      err('seatMatrix.posts', 'seat_post_missing', { post: 'lsi' }),
      err('seatMatrix.posts[1].post', 'seat_post_unknown'),
    ]);
  });
  it('TC-R1-11-12 (__proto__) an entry with the post __proto__ and no such root post', () => {
    expect(errorsOf(load(sm1(set({ 'seatMatrix.posts[1].post': '__proto__' }))))).toStrictEqual([
      err('seatMatrix.posts', 'seat_post_missing', { post: 'lsi' }),
      err('seatMatrix.posts[1].post', 'seat_post_unknown'),
    ]);
  });
  it('TC-R1-11-13 (a) a root post with no entry', () => {
    const change = append('posts', {
      ...post('sergeant', 10),
      names: { en: 'Sergeant', bn: 'সার্জেন্ট' },
    });
    expect(errorsOf(load(sm1(change)))).toStrictEqual([
      err('seatMatrix.posts', 'seat_post_missing', { post: 'sergeant' }),
    ]);
  });
  it('TC-R1-11-13 (b) 2 root posts with no entry, in the order of the root posts', () => {
    const result = load(
      sm1((config) => {
        append('posts', post('sergeant', 10))(config);
        append('posts', post('asi', 5))(config);
      }),
    );
    expect(errorsOf(result)).toStrictEqual([
      err('seatMatrix.posts', 'seat_post_missing', { post: 'sergeant' }),
      err('seatMatrix.posts', 'seat_post_missing', { post: 'asi' }),
    ]);
  });
  it('TC-R1-11-14 a 2nd entry of the same post gives seat_post_duplicate only', () => {
    const result = load(
      sm1((config) => {
        const first = structuredClone(getAt(config, 'seatMatrix.posts[0]')) as JsonObject;
        append('seatMatrix.posts', first)(config);
        setAt(config, 'seatMatrix.posts[2].vertical.UR.seats', 41);
      }),
    );
    expect(errorsOf(result)).toStrictEqual([
      err('seatMatrix.posts[2].post', 'seat_post_duplicate'),
    ]);
  });
});

describe('TC-R1-11-15 the 6 vertical categories (Review Focus line 4)', () => {
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    ['a', remove(`${SI}.EWS`), [err(`${SI}.EWS`, 'missing')]],
    [
      'b',
      rename(SI, 'OBC-A', 'OBC'),
      [err(`${SI}.OBC`, 'unknown_key'), err(`${SI}.OBC-A`, 'missing')],
    ],
    [
      'c',
      rename(SI, 'OBC-A', 'obc-a'),
      [err(`${SI}.OBC-A`, 'missing'), err(`${SI}.obc-a`, 'unknown_key')],
    ],
    [
      'd',
      rename(SI, 'OBC-A', 'OBC A'),
      [err(`${SI}.OBC A`, 'unknown_key'), err(`${SI}.OBC-A`, 'missing')],
    ],
    ['e', rename(SI, 'UR', 'GEN'), [err(`${SI}.GEN`, 'unknown_key'), err(`${SI}.UR`, 'missing')]],
    ['f', set({ [`${SI}.PH`]: { seats: 0 } }), [err(`${SI}.PH`, 'unknown_key')]],
  ])('TC-R1-11-15 (%s)', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-11-16 the seats of a cell', () => {
  it.each<[string, Change]>([
    ['a', set({ [`${SI}.ST.seats`]: 0, 'posts[0].total': 94 })],
    [
      'b',
      set({
        'posts[1].total': 1_000_000,
        [`${LSI}.UR`]: { seats: 1_000_000 },
        [`${LSI}.SC`]: { seats: 0 },
        [`${LSI}.ST`]: { seats: 0 },
        [`${LSI}.OBC-A`]: { seats: 0 },
        [`${LSI}.OBC-B`]: { seats: 0 },
        [`${LSI}.EWS`]: { seats: 0 },
      }),
    ],
  ])('TC-R1-11-16 (%s) is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
  it.each<[string, Change, ReturnType<typeof err>]>([
    ['c', set({ [`${SI}.ST.seats`]: 1_000_001 }), err(`${SI}.ST.seats`, 'invalid_value')],
    ['d', set({ [`${SI}.ST.seats`]: -1 }), err(`${SI}.ST.seats`, 'invalid_value')],
    ['e', set({ [`${SI}.ST.seats`]: 2.5 }), err(`${SI}.ST.seats`, 'invalid_value')],
    ['f', set({ [`${SI}.ST.seats`]: '6' }), err(`${SI}.ST.seats`, 'invalid_value')],
    ['g', set({ [`${SI}.ST.seats`]: null }), err(`${SI}.ST.seats`, 'invalid_value')],
    ['h', remove(`${SI}.ST.seats`), err(`${SI}.ST.seats`, 'missing')],
    ['i', set({ [`${SI}.ST`]: 6 }), err(`${SI}.ST`, 'invalid_value')],
    ['j', set({ [`${SI}.ST.reserved`]: 1 }), err(`${SI}.ST.reserved`, 'unknown_key')],
  ])('TC-R1-11-16 (%s) gives exactly 1 error', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([expected]);
  });
});

describe('TC-R1-11-17 the sum of the seats of a post', () => {
  it.each<[string, Change, ReturnType<typeof err>]>([
    [
      'a',
      set({ [`${SI}.UR.seats`]: 41 }),
      err(SI, 'seat_total_mismatch', { expected: 100, actual: 101 }),
    ],
    [
      'b',
      set({ [`${SI}.UR.seats`]: 39 }),
      err(SI, 'seat_total_mismatch', { expected: 100, actual: 99 }),
    ],
    [
      'e',
      set({ 'posts[1].total': 0 }),
      err(LSI, 'seat_total_mismatch', { expected: 0, actual: 20 }),
    ],
  ])('TC-R1-11-17 (%s) gives exactly 1 error', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([expected]);
  });
  it.each<[string, Change]>([
    ['c', set({ [`${SI}.UR.seats`]: 39, [`${SI}.SC.seats`]: 23 })],
    [
      'd',
      (config) => {
        append('posts', { code: 'nil', names: { en: 'Nil post', bn: 'শূন্য পদ' }, total: 0 })(config);
        append('seatMatrix.posts', {
          post: 'nil',
          vertical: Object.fromEntries(
            ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'].map((category) => [category, { seats: 0 }]),
          ),
        })(config);
      },
    ],
  ])('TC-R1-11-17 (%s) is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
});

describe('TC-R1-11-18 the checks run only on valid values', () => {
  it.each<[string, Change, ReturnType<typeof err>]>([
    ['a', set({ [`${SI}.UR.seats`]: '40' }), err(`${SI}.UR.seats`, 'invalid_value')],
    ['b', set({ 'posts[0].total': -1 }), err('posts[0].total', 'invalid_value')],
    ['c', set({ [`${SI}.SC.seats`]: -1 }), err(`${SI}.SC.seats`, 'invalid_value')],
    ['d', set({ [`${LSI}.UR.seats`]: 1.5 }), err(`${LSI}.UR.seats`, 'invalid_value')],
  ])('TC-R1-11-18 (%s) gives only invalid_value', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([expected]);
  });
});

describe('TC-R1-11-19 no horizontal number is above its vertical number', () => {
  it.each<[string, Change]>([
    ['a', set({ [`${SI}.SC.horizontal`]: { exsm: 0, cv: 22 } })],
    ['c', set({ [`${SI}.ST.horizontal`]: { exsm: 0 } })],
  ])('TC-R1-11-19 (%s) is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    [
      'b',
      set({ [`${SI}.SC.horizontal.cv`]: 23 }),
      [
        err(`${SI}.SC`, 'horizontal_sum_above_vertical', { max: 22 }),
        err(`${SI}.SC.horizontal.cv`, 'horizontal_above_vertical', { max: 22 }),
      ],
    ],
    [
      'd',
      set({
        [`${SI}.ST.seats`]: 0,
        [`${SI}.ST.horizontal`]: { exsm: 1 },
        [`${SI}.UR.seats`]: 46,
      }),
      [
        err(`${SI}.ST`, 'horizontal_sum_above_vertical', { max: 0 }),
        err(`${SI}.ST.horizontal.exsm`, 'horizontal_above_vertical', { max: 0 }),
      ],
    ],
    [
      'e',
      set({ [`${SI}.UR.horizontal`]: { exsm: 41, cv: 41 } }),
      [
        err(`${SI}.UR`, 'horizontal_sum_above_vertical', { max: 40 }),
        err(`${SI}.UR.horizontal.cv`, 'horizontal_above_vertical', { max: 40 }),
        err(`${SI}.UR.horizontal.exsm`, 'horizontal_above_vertical', { max: 40 }),
      ],
    ],
  ])('TC-R1-11-19 (%s)', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-11-44 the sum of the horizontal kinds of a cell (owner answer Q1)', () => {
  it.each<[string, Change]>([
    ['a', set({ [`${SI}.UR.horizontal`]: { exsm: 20, cv: 20 } })],
    ['b', set({ [`${SI}.UR.horizontal`]: { exsm: 40, msp: 0 } })],
  ])('TC-R1-11-44 (%s) a sum equal to or below the seats is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    [
      'c',
      set({ [`${SI}.UR.horizontal`]: { exsm: 20, cv: 21 } }),
      [err(`${SI}.UR`, 'horizontal_sum_above_vertical', { max: 40 })],
    ],
    [
      'd',
      set({
        [`${SI}.OBC-A.horizontal`]: { exsm: 2, cv: 2, hg_nvf: 2, msp: 2, sports: 2, others: 1 },
      }),
      [err(`${SI}.OBC-A`, 'horizontal_sum_above_vertical', { max: 10 })],
    ],
    [
      'e',
      set({ [`${SI}.UR.horizontal`]: { exsm: 40, ncc: 1 } }),
      [err(`${SI}.UR.horizontal.ncc`, 'unknown_horizontal_kind')],
    ],
    [
      'f',
      set({ [`${SI}.UR.horizontal`]: { exsm: 40, cv: -1 } }),
      [err(`${SI}.UR.horizontal.cv`, 'invalid_value')],
    ],
    [
      'g',
      set({ [`${SI}.UR.horizontal`]: { exsm: 30, cv: 30 }, [`${SI}.UR.seats`]: '40' }),
      [err(`${SI}.UR.seats`, 'invalid_value')],
    ],
    [
      'h',
      set({ [`${LSI}.UR.horizontal`]: { exsm: 5, cv: 4 } }),
      [err(`${LSI}.UR`, 'horizontal_sum_above_vertical', { max: 8 })],
    ],
  ])('TC-R1-11-44 (%s)', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-11-20 the numbers of horizontal', () => {
  it.each([
    ['a', -1],
    ['b', 1.5],
    ['c', '4'],
    ['d', 1_000_001],
    ['e', null],
  ])('TC-R1-11-20 (%s) gives exactly 1 error invalid_value', (_, value) => {
    expect(errorsOf(load(sm1(set({ [`${SI}.UR.horizontal.cv`]: value }))))).toStrictEqual([
      err(`${SI}.UR.horizontal.cv`, 'invalid_value'),
    ]);
  });
  it('TC-R1-11-20 (f) horizontal that is not an object', () => {
    expect(errorsOf(load(sm1(set({ [`${SI}.UR.horizontal`]: [4] }))))).toStrictEqual([
      err(`${SI}.UR.horizontal`, 'invalid_value'),
    ]);
  });
});

describe('TC-R1-11-21 a horizontal kind is known (Review Focus line 4)', () => {
  it.each([
    ['a', 'ncc'],
    ['b', 'ExSM'],
    ['c', 'ex_sm'],
  ])('TC-R1-11-21 (%s) the key %s gives unknown_horizontal_kind', (_, key) => {
    expect(errorsOf(load(sm1(set({ [`${SI}.UR.horizontal.${key}`]: 1 }))))).toStrictEqual([
      err(`${SI}.UR.horizontal.${key}`, 'unknown_horizontal_kind'),
    ]);
  });
  it('TC-R1-11-21 (d) no kind: 1 error for each kind written in a cell, sorted', () => {
    const result = load(sm1(set({ 'seatMatrix.horizontalKinds': [] })));
    const unknown = (path: string) => err(path, 'unknown_horizontal_kind');
    expect(errorsOf(result)).toStrictEqual([
      unknown(`${SI}.EWS.horizontal.others`),
      unknown(`${SI}.OBC-A.horizontal.msp`),
      unknown(`${SI}.SC.horizontal.cv`),
      unknown(`${SI}.SC.horizontal.exsm`),
      unknown(`${SI}.UR.horizontal.cv`),
      unknown(`${SI}.UR.horizontal.exsm`),
      unknown(`${SI}.UR.horizontal.hg_nvf`),
      unknown(`${SI}.UR.horizontal.sports`),
      unknown(`${LSI}.UR.horizontal.cv`),
    ]);
  });
  it('TC-R1-11-21 (__proto__) the key __proto__ gives unknown_horizontal_kind', () => {
    const copy = sm1(set({ [`${SI}.UR.horizontal.__proto__`]: 1 }));
    expect(new TextDecoder().decode(copy.bytes)).toContain('"__proto__": 1');
    expect(errorsOf(load(copy))).toStrictEqual([
      err(`${SI}.UR.horizontal.__proto__`, 'unknown_horizontal_kind'),
    ]);
  });
  it.each<[string, Change]>([
    ['e', set({ [`${SI}.UR.horizontal.msp`]: 0 })],
    ['f', set({ [`${SI}.UR.horizontal`]: {} })],
  ])('TC-R1-11-21 (%s) is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
});

/**
 * A change that gives each cell of `si` the split `{ M: <seats> }`, then sets the values
 * (owner answer Q2: a post has a split in each of its 6 cells or in none).
 */
function siSplit(values: Record<string, unknown> = {}): Change {
  return (config) => {
    for (const category of CATEGORIES) {
      setAt(config, `${SI}.${category}.byGender`, { M: getAt(config, `${SI}.${category}.seats`) });
    }
    set(values)(config);
  };
}

describe('TC-R1-11-22 the split by gender (Review Focus line 4)', () => {
  const at = `${SI}.UR.byGender`;
  it.each<[string, Change]>([
    ['a', siSplit({ [at]: { M: 30, F: 10 } })],
    [
      'i',
      siSplit({
        [`${SI}.ST.seats`]: 0,
        [`${SI}.ST.byGender`]: {},
        [`${SI}.UR.seats`]: 46,
        [at]: { M: 46 },
      }),
    ],
  ])('TC-R1-11-22 (%s) is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
  it.each<[string, unknown, ReturnType<typeof err>[]]>([
    ['b', { M: 30, F: 9 }, [err(at, 'gender_split_mismatch', { expected: 40, actual: 39 })]],
    ['c', { M: 30, F: 10, T: 1 }, [err(at, 'gender_split_mismatch', { expected: 40, actual: 41 })]],
    ['d', {}, [err(at, 'gender_split_mismatch', { expected: 40, actual: 0 })]],
    ['e', { M: 40, X: 0 }, [err(`${at}.X`, 'unknown_key')]],
    [
      'f',
      { m: 40 },
      [
        err(at, 'gender_split_mismatch', { expected: 40, actual: 0 }),
        err(`${at}.m`, 'unknown_key'),
      ],
    ],
    ['g', { M: -1, F: 41 }, [err(`${at}.M`, 'invalid_value')]],
    ['h', { M: '40' }, [err(`${at}.M`, 'invalid_value')]],
  ])('TC-R1-11-22 (%s)', (_, byGender, expected) => {
    expect(errorsOf(load(sm1(siSplit({ [at]: byGender }))))).toStrictEqual(expected);
  });
});

describe('TC-R1-11-45 a post has a split by gender in each of its 6 cells or in none (owner answer Q2)', () => {
  const partial = (path: string) => err(path, 'gender_split_partial');
  it.each<[string, Change]>([
    ['a', siSplit()],
    [
      'b',
      (config) => {
        for (const category of CATEGORIES) {
          removeAt(config, `${LSI}.${category}.byGender`);
        }
      },
    ],
  ])('TC-R1-11-45 (%s) a split in all or in none of the cells is valid', (_, change) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual([]);
  });
  it.each<[string, Change, ReturnType<typeof err>[]]>([
    ['c', remove(`${LSI}.EWS.byGender`), [partial(`${LSI}.EWS`)]],
    [
      'd',
      set({ [`${SI}.UR.byGender`]: { M: 40 } }),
      [
        partial(`${SI}.EWS`),
        partial(`${SI}.OBC-A`),
        partial(`${SI}.OBC-B`),
        partial(`${SI}.SC`),
        partial(`${SI}.ST`),
      ],
    ],
    [
      'e',
      siSplit({ [`${SI}.UR.byGender`]: 40, [`${SI}.SC.byGender`]: { M: 21 } }),
      [
        err(`${SI}.SC.byGender`, 'gender_split_mismatch', { expected: 22, actual: 21 }),
        err(`${SI}.UR.byGender`, 'invalid_value'),
      ],
    ],
    [
      'f',
      (config) => {
        removeAt(config, `${LSI}.ST`);
        removeAt(config, `${LSI}.SC.byGender`);
      },
      [err(`${LSI}.SC`, 'gender_split_partial'), err(`${LSI}.ST`, 'missing')],
    ],
    [
      'g',
      set({ [`${SI}.UR.byGender`]: 40 }),
      [
        partial(`${SI}.EWS`),
        partial(`${SI}.OBC-A`),
        partial(`${SI}.OBC-B`),
        partial(`${SI}.SC`),
        partial(`${SI}.ST`),
        err(`${SI}.UR.byGender`, 'invalid_value'),
      ],
    ],
  ])('TC-R1-11-45 (%s)', (_, change, expected) => {
    expect(errorsOf(load(sm1(change)))).toStrictEqual(expected);
  });
});

describe('TC-R1-11-23 all errors in 1 run, sorted', () => {
  it('TC-R1-11-23 a file with 4 faults gives exactly 5 errors', () => {
    const result = load(
      sm1(
        set({
          'posts[1].total': '20',
          [`${SI}.SC.horizontal.cv`]: 23,
          [`${SI}.UR.horizontal.ncc`]: 1,
          [`${LSI}.EWS.byGender`]: { F: 2 },
        }),
      ),
    );
    expect(errorsOf(result)).toStrictEqual([
      err('posts[1].total', 'invalid_value'),
      err(`${SI}.SC`, 'horizontal_sum_above_vertical', { max: 22 }),
      err(`${SI}.SC.horizontal.cv`, 'horizontal_above_vertical', { max: 22 }),
      err(`${SI}.UR.horizontal.ncc`, 'unknown_horizontal_kind'),
      err(`${LSI}.EWS.byGender`, 'gender_split_mismatch', { expected: 3, actual: 2 }),
    ]);
  });
});

describe('TC-R1-11-27 the committed drive files do not change', () => {
  it.each(['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'])(
    'TC-R1-11-27 (load) %s loads with no posts and no seat matrix',
    (code) => {
      const result = loadDriveConfig(driveBytes(code), drivePath(code));
      expect(errorsOf(result)).toStrictEqual([]);
      expect(result.ok && result.facts.posts).toBeNull();
      expect(result.ok && result.facts.seatMatrix).toBeNull();
      const report = JSON.parse(driveText(code, 'v1.report.json')) as { contentHash: string };
      expect(result.ok && result.contentHash).toBe(report.contentHash);
      const parsed = JSON.parse(driveText(code)) as JsonObject;
      expect(Object.hasOwn(parsed, 'posts')).toBe(false);
      expect(Object.hasOwn(parsed, 'seatMatrix')).toBe(false);
    },
  );
});
