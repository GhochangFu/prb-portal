// The form contract of the seat matrix of a draft (R1-108 Task 18): the names of the fields, the
// steps, the values that the console cannot send, the body of the call, and the field of each error
// of the check.
import { describe, expect, it } from 'vitest';
import { DRAFT_TEXT } from '../lib/draft-messages.js';
import type { CheckError } from '../lib/draft-view.js';
import {
  kindRowsAfter,
  KIND_ROWS_MAX,
  readKindRows,
  seatErrorsOf,
  seatFormErrors,
  seatFormOf,
  seatInputOf,
  seatRows,
  seatsOfKind,
  type DraftSeatMatrix,
  type SeatForm,
} from '../lib/seat-form.js';

type Fields = Record<string, string>;

const NUL = String.fromCharCode(0);
const KINDS: Fields = {
  kinds: '2',
  'seat-kind-0-code': 'exsm',
  'seat-kind-0-nameEn': 'Ex-servicemen',
  'seat-kind-0-nameBn': 'প্রাক্তন সৈনিক',
  'seat-kind-1-code': 'msp',
  'seat-kind-1-nameEn': 'MSP',
  'seat-kind-1-nameBn': 'এমএসপি',
};
// 2 posts with 2 categories: the first with no split, the second with one.
const POSTS: Fields = {
  posts: '2',
  'seat-0-post': 'si',
  'seat-0-0-category': 'UR',
  'seat-0-0-seats': '40',
  'seat-0-0-h-0': '2',
  'seat-0-0-h-1': '',
  'seat-0-0-g-M': '',
  'seat-0-0-g-F': '',
  'seat-0-0-g-T': '',
  'seat-0-1-category': 'OBC-A',
  'seat-0-1-seats': '10',
  'seat-0-1-h-0': '0',
  'seat-0-1-h-1': '1',
  'seat-1-post': 'lsi',
  'seat-1-split': 'on',
  'seat-1-0-category': 'UR',
  'seat-1-0-seats': '8',
  'seat-1-0-g-F': '8',
  'seat-1-1-category': 'OBC-A',
  'seat-1-1-seats': '',
};
const FORM: Fields = { step: 'save', ...KINDS, ...POSTS };

function dataOf(fields: Fields): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}
function formOf(change: Fields = {}): SeatForm {
  const form = seatFormOf(dataOf({ ...FORM, ...change }));
  if (form === undefined) throw new Error('not a form of the page');
  return form;
}

const none = { M: null, F: null, T: null };
const INPUT = {
  kinds: [
    { code: 'exsm', nameEn: 'Ex-servicemen', nameBn: 'প্রাক্তন সৈনিক' },
    { code: 'msp', nameEn: 'MSP', nameBn: 'এমএসপি' },
  ],
  posts: [
    {
      post: 'si',
      split: false,
      cells: [
        {
          category: 'UR',
          seats: 40,
          horizontal: [
            { kind: 'exsm', seats: 2 },
            { kind: 'msp', seats: null },
          ],
          gender: null,
        },
        {
          category: 'OBC-A',
          seats: 10,
          horizontal: [
            { kind: 'exsm', seats: 0 },
            { kind: 'msp', seats: 1 },
          ],
          gender: null,
        },
      ],
    },
    {
      post: 'lsi',
      split: true,
      cells: [
        {
          category: 'UR',
          seats: 8,
          horizontal: [
            { kind: 'exsm', seats: null },
            { kind: 'msp', seats: null },
          ],
          gender: { ...none, F: 8 },
        },
        {
          category: 'OBC-A',
          seats: null,
          horizontal: [
            { kind: 'exsm', seats: null },
            { kind: 'msp', seats: null },
          ],
          gender: none,
        },
      ],
    },
  ],
};
const MATRIX: DraftSeatMatrix = { present: true, categories: ['UR', 'OBC-A'], ...INPUT };

describe('the form of the seat matrix', () => {
  it('TC-R1-108-99 (console) each field of the contract goes into the body, an empty one as null', () => {
    expect(seatFormErrors(formOf())).toEqual([]);
    expect(seatInputOf(formOf())).toEqual(INPUT);
    // An unknown field has no effect.
    const more = {
      constructor: 'x',
      'seat-9-post': 'x',
      'seat-0-7-seats': 'x',
      'seat-kind-9-code': 'x',
    };
    expect(seatInputOf(formOf(more))).toEqual(INPUT);
    // The gender fields of a post with no split are not used.
    expect(seatFormErrors(formOf({ 'seat-0-0-g-M': 'abc' }))).toEqual([]);
    expect(seatInputOf(formOf({ 'seat-0-0-g-M': 'abc' }))).toEqual(INPUT);
    expect(seatInputOf(formOf({ 'seat-0-0-seats': ' 1000001 ' })).posts[0]?.cells[0]?.seats).toBe(
      1_000_001,
    );
  });

  it('TC-R1-108-99 (console, form) a count, a step or a hidden value that the page does not send', () => {
    for (const bad of [
      { kinds: '' },
      { kinds: '-1' },
      { kinds: '02' },
      { kinds: '41' },
      { posts: '0' },
      { posts: '61' },
      { posts: '1.5' },
      { step: '' },
      { step: 'delete' },
      { step: 'remove-kind-2' },
      { step: 'remove-kind-x' },
      { step: 'remove-kind-' },
      { 'seat-0-post': '' },
      { 'seat-0-post': 'a'.repeat(65) },
      { 'seat-1-0-category': '' },
      { 'seat-1-0-category': 'XX' },
      { 'seat-0-1-category': 'UR' },
      { 'seat-kind-0-nameBn': NUL },
      { 'seat-0-0-seats': NUL },
    ]) {
      expect(seatFormOf(dataOf({ ...FORM, ...bad })), JSON.stringify(bad)).toBeUndefined();
    }
  });

  it('TC-R1-108-99 (console, digits) a text that is not 1 to 7 digits has the sentence at its field', () => {
    for (const text of ['১২', '-1', '1.5', '12345678', 'abc', '1,000', '1e3']) {
      for (const field of ['seat-0-0-seats', 'seat-0-1-h-1', 'seat-1-0-g-F']) {
        expect(seatFormErrors(formOf({ [field]: text })), `${field} ${text}`).toMatchObject([
          { field, text: DRAFT_TEXT.formErrors.not_a_number },
        ]);
      }
    }
    expect(seatFormErrors(formOf({ 'seat-0-1-h-1': 'x' }))[0]?.label).toBe(
      'Post si, OBC-A: seats of MSP',
    );
    expect(seatFormErrors(formOf({ 'seat-1-0-g-F': 'x' }))[0]?.label).toBe('Post lsi, UR: female');
  });

  it('TC-R1-108-63 (form) the kinds: an empty row, a double code and an empty name', () => {
    const empty = { 'seat-kind-1-code': ' ', 'seat-kind-1-nameEn': '', 'seat-kind-1-nameBn': '' };
    const cleared = formOf({ ...empty, 'seat-0-1-h-1': '' });
    expect(seatFormErrors(cleared)).toEqual([]);
    expect(seatInputOf(cleared).kinds).toEqual([INPUT.kinds[0]]);
    expect(seatInputOf(cleared).posts[0]?.cells[1]?.horizontal).toEqual([
      { kind: 'exsm', seats: 0 },
    ]);
    // A row with seats is not empty: the seats do not go away with no message.
    const { kindErrors } = DRAFT_TEXT;
    expect(seatFormErrors(formOf(empty)).map(({ field, text }) => [field, text])).toEqual([
      ['seat-kind-1-code', kindErrors.code],
      ['seat-kind-1-nameEn', kindErrors.name],
      ['seat-kind-1-nameBn', kindErrors.name],
    ]);
    expect(seatFormErrors(formOf({ 'seat-kind-1-code': ' exsm ' }))).toMatchObject([
      { field: 'seat-kind-1-code', label: 'Kind 2: code', text: kindErrors.double },
    ]);
  });

  it('TC-R1-108-63 (steps) add-kind keeps the values, and remove-kind takes the kind out of each cell', () => {
    expect(seatInputOf(formOf({ step: 'add-kind' }))).toEqual(INPUT);
    expect(kindRowsAfter(formOf({ step: 'add-kind' }))).toBe(3);
    expect(kindRowsAfter(formOf())).toBeUndefined();
    const full = formOf({ step: 'add-kind', kinds: String(KIND_ROWS_MAX) });
    expect(kindRowsAfter(full)).toBe(KIND_ROWS_MAX);

    const removed = formOf({ step: 'remove-kind-0', 'seat-0-0-h-0': 'abc' });
    // A value that goes away does not stop its own removal.
    expect(seatFormErrors(removed)).toEqual([]);
    const input = seatInputOf(removed);
    expect(input.kinds).toEqual([INPUT.kinds[1]]);
    expect(input.posts.flatMap(({ cells }) => cells).map((cell) => cell.horizontal)).toEqual([
      [{ kind: 'msp', seats: null }],
      [{ kind: 'msp', seats: 1 }],
      [{ kind: 'msp', seats: null }],
      [{ kind: 'msp', seats: null }],
    ]);
    expect(seatFormErrors(formOf({ step: 'remove-kind-0', 'seat-0-1-h-1': 'x' }))).toMatchObject([
      { field: 'seat-0-1-h-1' },
    ]);
    expect(seatsOfKind(MATRIX, 0)).toBe(2);
    expect(seatsOfKind(MATRIX, 1)).toBe(1);
  });

  it('TC-R1-108-63 (rows) the number of rows in the query is from 1 to 21', () => {
    expect(readKindRows({ rows: '21' })).toBe(21);
    for (const bad of ['0', '22', '-1', '1.5', 'x', ['3', '4'], undefined]) {
      expect(readKindRows({ rows: bad })).toBe(0);
    }
  });

  it('TC-R1-108-49 (matrix rows) the plain page has each typed cell, and the value now of a conflict', () => {
    const typed = formOf({ 'seat-0-0-seats': '39' });
    const rows = seatRows(typed, null);
    expect(rows.every((row) => row.present === null)).toBe(true);
    expect(rows).toContainEqual({ label: 'Post si, UR: seats', present: null, typed: '39' });
    expect(rows).toContainEqual({
      label: 'Kind 1: English name',
      present: null,
      typed: 'Ex-servicemen',
    });
    // The gender fields only for a post with a split.
    expect(rows.filter(({ label }) => label.includes('female')).map(({ label }) => label)).toEqual([
      'Post lsi, UR: female',
      'Post lsi, OBC-A: female',
    ]);
    const [si, lsi] = MATRIX.posts;
    if (si === undefined || lsi === undefined) throw new Error('no posts');
    // The kinds and the posts have another order now: the codes find the values.
    const now: DraftSeatMatrix = {
      ...MATRIX,
      kinds: [...MATRIX.kinds].reverse(),
      posts: [lsi, si],
    };
    const both = seatRows(typed, now);
    expect(both).toContainEqual({ label: 'Post si, UR: seats', present: '40', typed: '39' });
    expect(both).toContainEqual({ label: 'Post si, UR: seats of MSP', present: '', typed: '' });
    expect(both).toContainEqual({
      label: 'Post si, OBC-A: seats of MSP',
      present: '1',
      typed: '1',
    });
    expect(both).toContainEqual({
      label: 'Kind 1: English name',
      present: 'Ex-servicemen',
      typed: 'Ex-servicemen',
    });
    // A post and a kind that another person added are there too.
    const added = seatRows(formOf({ posts: '1', kinds: '1' }), MATRIX);
    expect(added).toContainEqual({ label: 'Post lsi, UR: seats', present: '8', typed: '' });
    expect(added.some(({ present, typed: text }) => present === 'msp' && text === '')).toBe(true);
  });
});

describe('the errors of the check at the seat matrix', () => {
  const error = (path: string, code: string, params: CheckError['params'] = {}): CheckError => ({
    source: 'config',
    path,
    code,
    params,
  });
  // The entries of the file have another order than the posts of the page.
  const ORDER = ['lsi', 'si', 'gone'];
  const at = (path: string, code: string, params?: CheckError['params']) =>
    seatErrorsOf([error(path, code, params)], MATRIX, ORDER)[0];

  it('TC-R1-108-61 (field) each error goes to its post and its cell, in plain words', () => {
    const cases: [string, string, CheckError['params'], string][] = [
      ['posts[1].vertical', 'seat_total_mismatch', { expected: 100, actual: 99 }, 'seat-0'],
      [
        'posts[1].vertical.UR.horizontal.exsm',
        'horizontal_above_vertical',
        { max: 40 },
        'seat-0-0-h-0',
      ],
      ['posts[1].vertical.UR.horizontal.gone', 'unknown_horizontal_kind', {}, 'seat-0-0-seats'],
      ['posts[1].vertical.UR', 'horizontal_sum_above_vertical', { max: 40 }, 'seat-0-0-seats'],
      ['posts[1].vertical.OBC-A.seats', 'missing', {}, 'seat-0-1-seats'],
      ['posts[1].vertical.UR.seats', 'invalid_value', {}, 'seat-0-0-seats'],
      [
        'posts[0].vertical.UR.byGender',
        'gender_split_mismatch',
        { expected: 8, actual: 7 },
        'seat-1-0-g-M',
      ],
      ['posts[0].vertical.UR.byGender.F', 'invalid_value', {}, 'seat-1-0-g-F'],
      ['posts[0].vertical.OBC-A', 'gender_split_partial', {}, 'seat-1-1-seats'],
      ['posts[0].vertical.EWS', 'missing', {}, 'seat-1'],
      ['posts', 'seat_post_missing', { post: 'si' }, 'seat-0'],
      ['posts[2].post', 'seat_post_unknown', {}, 'seat-matrix'],
      ['horizontalKinds', 'invalid_value', {}, 'seat-kinds'],
      ['horizontalKinds[1].code', 'duplicate_code', {}, 'seat-kind-1-code'],
      ['horizontalKinds[0].names.bn', 'missing_label', {}, 'seat-kind-0-nameBn'],
      ['horizontalKinds[7].code', 'invalid_value', {}, 'seat-kinds'],
    ];
    for (const [path, code, params, field] of cases) {
      const found = at(`seatMatrix.${path}`, code, params);
      expect(found?.field, `${path} ${code}`).toBe(field);
      for (const text of [found?.text ?? '', found?.label ?? '']) {
        expect(text, `${path} ${code}`).not.toBe('');
        expect(text).not.toMatch(/undefined|seatMatrix|technical person/);
        expect(text).not.toContain(code);
      }
    }
    expect(at('seatMatrix', 'seat_obc_form_mismatch')?.field).toBe('seat-matrix');
    expect(at('seatMatrix', 'seat_obc_option_refused')?.field).toBe('seat-matrix');
    expect(at('seatMatrix', 'missing')?.field).toBe('seat-matrix');
  });

  it('TC-R1-108-61 (text) the numbers and the maximum are in the sentence', () => {
    const total = at('seatMatrix.posts[1].vertical', 'seat_total_mismatch', {
      expected: 100,
      actual: 99,
    });
    expect(total?.label).toBe('Post si');
    expect(total?.text).toMatch(/100.*99/);
    expect(
      at('seatMatrix.posts[1].vertical.UR', 'horizontal_sum_above_vertical', { max: 40 })?.text,
    ).toContain('40');
    expect(
      at('seatMatrix.posts[0].vertical.UR.byGender', 'gender_split_mismatch', {
        expected: 8,
        actual: 7,
      })?.text,
    ).toMatch(/8.*7|7.*8/);
    expect(at('seatMatrix.horizontalKinds', 'invalid_value')?.text).toContain('At most 20 kinds');
  });

  it('TC-R1-108-100 (list) only the errors of the matrix, 1 time, in the order of the page', () => {
    const placed = seatErrorsOf(
      [
        error('names.en', 'missing_label'),
        error('seatMatrix.posts[0].vertical.UR.seats', 'invalid_value'),
        error('seatMatrix.posts[1].vertical.UR.seats', 'invalid_value'),
        error('seatMatrix.posts[1].vertical.UR.seats', 'invalid_value'),
        error('seatMatrix.posts[1].vertical', 'seat_total_mismatch', { expected: 100, actual: 99 }),
        error('seatMatrix.horizontalKinds[0].code', 'invalid_value'),
        { ...error('seatMatrix', 'missing'), source: 'candidates' },
      ],
      MATRIX,
      ORDER,
    );
    expect(placed.map(({ field }) => field)).toEqual([
      'seat-kind-0-code',
      'seat-0',
      'seat-0-0-seats',
      'seat-1-0-seats',
    ]);
    expect(
      seatErrorsOf([error('seatMatrix.posts[0].vertical', 'missing')], MATRIX, null)[0]?.field,
    ).toBe('seat-matrix');
  });
});
