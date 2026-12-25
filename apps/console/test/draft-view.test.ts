// The pure functions of the configuration drafts (R1-108 Task 6): the amounts and the numbers, the
// times, the rows of the posts, the field and the text of a check error, the form errors, the rows
// of the plain page, the outcomes and the closed lists of the query.
import { describe, expect, it } from 'vitest';
import type { PostAnswer } from '../lib/admin-api.server.js';
import { DRAFT_TEXT } from '../lib/draft-messages.js';
import {
  canWriteDrafts,
  checkErrorText,
  dateOfParts,
  DRAFT_ACTIONS,
  DRAFT_FIELD,
  draftFormErrors,
  draftOutcome,
  fieldLabel,
  fieldOfError,
  istInputOf,
  istStoredOf,
  numberOfText,
  paiseToRupees,
  placedErrors,
  postRowsOf,
  readDraftNotice,
  readDraftStartError,
  requestText,
  rupeesToPaise,
  typedRows,
  type CheckError,
  type DraftBasic,
  type SendRequest,
} from '../lib/draft-view.js';

const ID = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const TECHNICAL = 'A technical person must correct this.';

const post = (code: string) => ({ code, nameEn: `Post ${code}`, nameBn: 'পদ', total: 100 });
const BASIC: DraftBasic = {
  names: { en: 'Constable', bn: 'কনস্টেবল' },
  advertisementNo: 'KPC/2024',
  opensAt: '2024-03-01T00:00:01+05:30',
  closesAt: '2024-03-29T23:59:59+05:30',
  ageReferenceDate: '2024-01-01',
  editWindow: {
    opensAt: '2024-04-01T00:00:00+05:30',
    closesAt: '2024-04-07T23:59:59+05:30',
    maxEdits: 1,
    fieldCount: 0,
  },
  posts: [post('si'), post('lsi'), post('wsi')],
  seatMatrixPosts: ['wsi', 'si', 'lsi'],
  esahaj: { enabled: true, chargePaise: 2300 },
  feeRows: [
    { id: 'fee_full', applicationFee: 15000, processingCharge: 2000, hasRule: true },
    { id: 'fee_sc_st', applicationFee: 0, processingCharge: 2050, hasRule: false },
  ],
};

function error(path: string, code: string, params: CheckError['params'] = {}): CheckError {
  return { source: 'config', path, code, params };
}

const reader =
  (fields: Record<string, string>) =>
  (name: string): string =>
    fields[name] ?? '';

describe('the amounts and the numbers of a draft form', () => {
  it('TC-R1-108-37 rupees become paise with no float, and each bad text is refused', () => {
    const good: [string, number][] = [
      ['0', 0],
      ['150', 15000],
      ['150.5', 15050],
      ['19.99', 1999],
      ['8.29', 829],
      ['1000000', 100_000_000],
    ];
    for (const [text, paise] of good) {
      expect(rupeesToPaise(text), text).toEqual({ ok: true, paise });
      expect(rupeesToPaise(paiseToRupees(paise)), text).toEqual({ ok: true, paise });
    }
    for (const text of ['1000000.01', '-1', '150.505', '1e3', '1,500', '১৫০', '']) {
      expect(rupeesToPaise(text), text).toEqual({ ok: false });
    }
  });

  it('TC-R1-108-37 (field) a bad amount names its field and its row', () => {
    const errors = draftFormErrors('fees', {
      'fees-enabled': 'true',
      'fees-chargePaise': '-1',
      'fee-0-applicationFee': '150',
      'fee-0-processingCharge': '20',
      'fee-1-applicationFee': '1,500',
      'fee-1-processingCharge': '20.50',
    });
    expect(errors).toEqual([
      { field: 'fee-1-applicationFee', error: 'amount_invalid' },
      { field: 'fees-chargePaise', error: 'amount_invalid' },
    ]);
    expect(errors.map(({ field }) => fieldLabel(field))).toEqual([
      'Fee row 2: application fee',
      'e-Sahaj charge',
    ]);
    for (const { field } of errors) expect(field).toMatch(DRAFT_FIELD);
    for (const bad of ['', 'fee-1', 'post-1-constructor', 'names-toString', 'post-01-total', 'x']) {
      expect(() => fieldLabel(bad), bad).toThrow();
    }
  });

  it('TC-R1-108-91 (number) a number goes as typed, and a text that is no number is an error', () => {
    for (const [text, value] of [
      ['', null],
      ['  ', null],
      ['0', 0],
      ['-1', -1],
      ['1.5', 1.5],
      [' 1000001 ', 1000001],
    ] as const) {
      expect(numberOfText(text), text).toEqual({ ok: true, value });
    }
    for (const text of ['abc', '১০০', '1e3', '1,000', '0x10', '--1', 'Infinity']) {
      expect(numberOfText(text), text).toEqual({ ok: false });
    }
    const rows = { rows: '2', step: 'save', 'post-0-total': '100' };
    const total = [{ field: 'post-1-total', error: 'not_a_number' }];
    expect(draftFormErrors('posts', { ...rows, 'post-1-total': 'abc' })).toEqual(total);
    expect(draftFormErrors('posts', { ...rows, 'post-1-total': '-1' })).toEqual([]);
    // A row that goes away does not stop its own removal, and it does not hide another row.
    const removed = { ...rows, 'post-1-total': 'abc' };
    expect(draftFormErrors('posts', { ...removed, step: 'remove-1' })).toEqual([]);
    expect(draftFormErrors('posts', { ...removed, step: 'remove-0' })).toEqual(total);
    const window = { 'edit-window-maxEdits': 'x' };
    expect(draftFormErrors('edit-window', { ...window, 'edit-window-enabled': 'true' })).toEqual([
      { field: 'edit-window-maxEdits', error: 'not_a_number' },
    ]);
    expect(draftFormErrors('edit-window', { ...window, 'edit-window-enabled': 'false' })).toEqual(
      [],
    );
    for (const action of ['start', 'names', 'dates', 'discard'] as const) {
      expect(draftFormErrors(action, { 'names-nameEn': '' })).toEqual([]);
    }
  });
});

describe('the times of a draft form', () => {
  it('TC-R1-108-50 (unit) the seconds and the Indian time stay', () => {
    for (const stored of ['2024-03-01T00:00:01+05:30', '2024-03-29T23:59:59+05:30']) {
      expect(istStoredOf(istInputOf(stored))).toBe(stored);
    }
    expect(istInputOf('2024-03-01T00:00:01+05:30')).toBe('2024-03-01T00:00:01');
    expect(istStoredOf('2027-03-01T00:00')).toBe('2027-03-01T00:00:00+05:30');
    expect(istStoredOf('')).toBe('');
    for (const other of ['', '2024-03-01', '2024-03-01T00:00:01Z', 'x']) {
      expect(istInputOf(other), other).toBe('');
    }
    // A text that is not a time goes as typed: the check shows the error.
    expect(istStoredOf('1 March')).toBe('1 March');
  });

  it('TC-R1-108-50 (date) the 3 parts of a date', () => {
    expect(dateOfParts('1', '2', '2027')).toBe('2027-02-01');
    expect(dateOfParts('29', '02', '2027')).toBe('2027-02-29');
    expect(dateOfParts('', ' ', '')).toBe('');
    expect(dateOfParts('', '2', '2027')).toBe('2027-02-');
  });
});

describe('the rows of the posts form', () => {
  const two = {
    rows: '2',
    step: 'save',
    'post-0-from': '0',
    'post-0-code': 'si',
    'post-0-nameEn': 'Sub-Inspector',
    'post-0-nameBn': 'সাব-ইন্সপেক্টর',
    'post-0-total': '100',
    'post-1-from': '1',
    'post-1-code': 'lsi',
    'post-1-nameEn': 'Lady Sub-Inspector',
    'post-1-nameBn': 'লেডি',
    'post-1-total': '',
  };
  const first = {
    from: 0,
    code: 'si',
    nameEn: 'Sub-Inspector',
    nameBn: 'সাব-ইন্সপেক্টর',
    total: 100,
  };
  const second = {
    from: 1,
    code: 'lsi',
    nameEn: 'Lady Sub-Inspector',
    nameBn: 'লেডি',
    total: null,
  };
  const empty = { from: null, code: '', nameEn: '', nameBn: '', total: null };

  it('TC-R1-108-48 (rows) the steps save, add-row and remove keep the other rows', () => {
    expect(postRowsOf(reader(two))).toEqual([first, second]);
    expect(postRowsOf(reader({ ...two, 'post-1-from': '' }))).toEqual([
      first,
      { ...second, from: null },
    ]);
    expect(postRowsOf(reader({ ...two, step: 'add-row' }))).toEqual([first, second, empty]);
    expect(postRowsOf(reader({ ...two, step: 'remove-0' }))).toEqual([second]);
    expect(postRowsOf(reader({ ...two, step: 'remove-1' }))).toEqual([first]);
    expect(postRowsOf(reader({ rows: '0', step: 'add-row' }))).toEqual([empty]);
    expect(postRowsOf(reader({ rows: '0', step: 'save' }))).toEqual([]);
  });

  it('TC-R1-108-48 (rows) a form that the page does not send gives undefined', () => {
    for (const bad of [
      { 'post-0-from': 'x' },
      { 'post-0-from': '-1' },
      { 'post-0-from': '1.5' },
      { rows: '' },
      { rows: '61' },
      { rows: '-1' },
      { rows: '02' },
      { step: '' },
      { step: 'remove-2' },
      { step: 'remove-x' },
      { step: 'delete' },
    ]) {
      expect(postRowsOf(reader({ ...two, ...bad })), JSON.stringify(bad)).toBeUndefined();
    }
  });
});

describe('the errors of the check', () => {
  // 1 error for each path of the basic data, with the ID of its field.
  const FIELDS: [CheckError, string][] = [
    [error('names.en', 'too_long', { max: 200 }), 'names-nameEn'],
    [error('names.bn', 'missing_label'), 'names-nameBn'],
    [error('names.bn', 'not_nfc'), 'names-nameBn'],
    [error('advertisementNo', 'too_long', { max: 64 }), 'names-advertisementNo'],
    [error('advertisementNo', 'invalid_value'), 'names-advertisementNo'],
    [error('opensAt', 'invalid_datetime'), 'dates-opensAt'],
    [error('opensAt', 'invalid_timezone'), 'dates-opensAt'],
    [error('closesAt', 'closes_before_opens'), 'dates-closesAt'],
    [error('ageReferenceDate', 'invalid_date'), 'dates-ageReferenceDate-day'],
    [error('rules.age.referenceDate', 'invalid_date'), 'dates-ageReferenceDate-day'],
    [
      error('ageReferenceDate', 'reference_date_mismatch', { rules: '2024-01-01' }),
      'dates-ageReferenceDate-day',
    ],
    [error('editWindow.opensAt', 'edit_before_close'), 'edit-window-opensAt'],
    [error('editWindow.closesAt', 'closes_before_opens'), 'edit-window-closesAt'],
    [error('editWindow.maxEdits', 'invalid_value'), 'edit-window-maxEdits'],
    [error('posts', 'invalid_value'), 'posts'],
    [error('posts[0].code', 'invalid_value'), 'post-0-code'],
    [error('posts[1].code', 'duplicate_code'), 'post-1-code'],
    [error('posts[1].names.en', 'missing_label'), 'post-1-nameEn'],
    [error('posts[2].names.bn', 'too_long', { max: 200 }), 'post-2-nameBn'],
    [error('posts[2].total', 'invalid_value'), 'post-2-total'],
    [error('rules.fee.rows[0].applicationFee', 'invalid_value'), 'fee-0-applicationFee'],
    [error('rules.fee.rows[1].processingCharge', 'invalid_value'), 'fee-1-processingCharge'],
    [
      error('rules.fee.rows[1].channels', 'esahaj_channel_mismatch', { expected: 2300 }),
      'fees-chargePaise',
    ],
    [error('rules.fee.rows[0].channels.esahaj', 'invalid_value'), 'fees-chargePaise'],
    [error('esahaj.enabled', 'invalid_value'), 'fees-enabled'],
    [error('esahaj.chargePaise', 'missing'), 'fees-chargePaise'],
    [
      error('seatMatrix.posts[1].vertical', 'seat_total_mismatch', { expected: 101, actual: 100 }),
      'post-0-total',
    ],
  ];
  const GENERAL: CheckError[] = [
    error('rules.form.fields[3].max', 'invalid_value'),
    error('', 'invalid_value'),
    error('rules.form.fields[3]', 'not_a_known_code'),
    error('editWindow.fields[0]', 'unknown_field'),
    error('rules.fee.rows[0].channels.online', 'missing'),
    error('rules.profileAreas[0].districts[0]', 'unknown_code'),
    error('pdf', 'legacy_layout_overflow'),
    { ...error('opensAt', 'invalid_datetime'), source: 'candidates' },
    { ...error('', 'invalid_json'), source: 'openPoints' },
  ];

  // The page of the seat matrix corrects these errors (R1-108, pull request 2).
  const SEATS: CheckError[] = [
    error('seatMatrix', 'invalid_value'),
    error('seatMatrix', 'seat_obc_form_mismatch'),
    error('seatMatrix', 'seat_obc_option_refused'),
    error('seatMatrix.posts', 'seat_post_missing', { post: 'si' }),
    error('seatMatrix.posts[0].vertical.UR', 'horizontal_sum_above_vertical', { max: 40 }),
    error('seatMatrix.posts[0].vertical.UR.horizontal.exsm', 'horizontal_above_vertical', {
      max: 40,
    }),
    error('seatMatrix.posts[0].vertical.UR.byGender', 'gender_split_mismatch', {
      expected: 8,
      actual: 7,
    }),
    error('seatMatrix.posts[0].vertical.UR', 'gender_split_partial'),
    error('seatMatrix.horizontalKinds', 'invalid_value'),
  ];

  it('TC-R1-108-61 (general) an error of the matrix has its own sentence and names its page', () => {
    const texts = SEATS.map((item) => {
      expect(fieldOfError(item, BASIC), item.code).toBeNull();
      return checkErrorText(item);
    });
    expect(new Set(texts).size).toBe(SEATS.length);
    for (const [index, text] of texts.entries()) {
      expect(text).toContain(DRAFT_TEXT.seatPage);
      expect(text).not.toMatch(/technical person|undefined|not built/);
      expect(text).not.toContain(SEATS[index]?.code ?? '');
    }
  });

  it('TC-R1-108-45 each error of the basic data goes to its field with a text in plain words', () => {
    for (const [item, field] of FIELDS) {
      const label = `${item.path} ${item.code}`;
      const target = fieldOfError(item, BASIC);
      expect(target?.field, label).toBe(field);
      expect(DRAFT_ACTIONS, label).toContain(target?.form);
      // The form of the field is the first part of its name.
      const form = { post: 'posts', fee: 'fees' }[field.split('-')[0] ?? ''] ?? target?.form;
      expect(target?.form, label).toBe(form);
    }
    expect(checkErrorText(error('names.en', 'too_long', { max: 200 }))).toContain('200');
    const total = checkErrorText(
      error('seatMatrix.posts[1].vertical', 'seat_total_mismatch', { expected: 101, actual: 100 }),
    );
    expect(total).toContain('101');
    expect(total).toContain('100');
    expect(total).not.toContain('technical person');
  });

  it('TC-R1-108-45 an error of another part goes to the general list, and no error is lost', () => {
    for (const item of GENERAL) {
      const label = `${item.path} ${item.code}`;
      expect(fieldOfError(item, BASIC), label).toBeNull();
      expect(checkErrorText(item).endsWith(TECHNICAL), label).toBe(true);
    }
    // A row that the draft does not have.
    expect(fieldOfError(error('posts[3].code', 'invalid_value'), BASIC)).toBeNull();
    expect(
      fieldOfError(error('rules.fee.rows[2].applicationFee', 'invalid_value'), BASIC),
    ).toBeNull();

    const all = [...FIELDS.map(([item]) => item), ...GENERAL];
    const texts = all.map((item) => checkErrorText(item));
    expect(texts).toHaveLength(all.length);
    texts.forEach((text, index) => {
      const item = all[index];
      expect(text.trim(), item?.code).not.toBe('');
      expect(text).not.toContain('undefined');
      expect([item?.path, item?.code]).not.toContain(text);
      expect(text.includes(item?.code ?? ''), item?.code).toBe(false);
    });
    // A missing number of the answer does not break the text.
    expect(checkErrorText(error('names.en', 'too_long'))).not.toContain('undefined');
    expect(checkErrorText(error('names.en', 'constructor'))).not.toContain('function');
  });

  it('TC-R1-108-45 (matrix order) a total error goes to the post that the matrix entry names', () => {
    const at = (entry: number): CheckError =>
      error(`seatMatrix.posts[${String(entry)}].vertical`, 'seat_total_mismatch', {
        expected: 101,
        actual: 100,
      });
    expect(fieldOfError(at(0), BASIC)).toEqual({ form: 'posts', field: 'post-2-total' });
    expect(fieldOfError(at(1), BASIC)).toEqual({ form: 'posts', field: 'post-0-total' });
    expect(fieldOfError(at(0), { ...BASIC, seatMatrixPosts: null })).toBeNull();
    expect(fieldOfError(at(7), BASIC)).toBeNull();
    expect(fieldOfError(at(0), { ...BASIC, seatMatrixPosts: ['other'] })).toBeNull();
    expect(fieldOfError(error('seatMatrix.posts[0].vertical', 'invalid_value'), BASIC)).toBeNull();
  });

  it('TC-R1-108-45 (placed) the errors are in the order of the page, and an equal error is there 1 time', () => {
    const channel = 'esahaj_channel_mismatch';
    const placed = placedErrors(
      [
        error('ageReferenceDate', 'invalid_date'),
        error('posts', 'invalid_value'),
        error('posts[1].total', 'invalid_value'),
        error('posts[1].code', 'invalid_value'),
        error('posts[0].total', 'invalid_value'),
        error('names.en', 'missing_label'),
        error('rules.age.referenceDate', 'invalid_date'),
        error('rules.fee.rows[0].applicationFee', 'invalid_value'),
        error('rules.fee.rows[0].channels', channel),
        error('rules.fee.rows[1].channels', channel),
        error('rules.form', 'unknown_key'),
        error('rules.form', 'unknown_key'),
        error('', 'other_code'),
      ],
      BASIC,
    );
    expect(placed.fields.map(({ form, field, label }) => [form, field, label])).toEqual([
      ['names', 'names-nameEn', 'English name'],
      ['dates', 'dates-ageReferenceDate-day', 'Age reference date'],
      ['posts', 'posts', 'Posts'],
      ['posts', 'post-0-total', 'Post 1: total'],
      ['posts', 'post-1-code', 'Post 2: code'],
      ['posts', 'post-1-total', 'Post 2: total'],
      ['fees', 'fees-chargePaise', 'e-Sahaj charge'],
      ['fees', 'fee-0-applicationFee', 'Fee row 1: application fee'],
    ]);
    expect(placed.fields[3]?.text).toBe(checkErrorText(error('posts[0].total', 'invalid_value')));
    expect(placed.general).toHaveLength(2);
    expect(placed.general.every((text) => text.endsWith(TECHNICAL))).toBe(true);
    expect(placedErrors([], BASIC)).toEqual({ fields: [], general: [] });
  });
});

describe('the rows of the plain page of a refused save', () => {
  it('TC-R1-108-49 (typed) each field has its label, its present value and its typed value', () => {
    expect(
      typedRows('names', { 'names-nameEn': 'A', 'names-nameBn': 'ক' }, BASIC).map((row) => [
        row.present,
        row.typed,
      ]),
    ).toEqual([
      ['Constable', 'A'],
      ['কনস্টেবল', 'ক'],
      ['KPC/2024', ''],
    ]);
    const dates = {
      'dates-opensAt': '2027-03-01T00:00',
      'dates-ageReferenceDate-day': '1',
      'dates-ageReferenceDate-month': 'x',
      'dates-ageReferenceDate-year': '2027',
    };
    const rows = typedRows('dates', dates, BASIC);
    expect(rows[0]?.present).toBe('2024-03-01T00:00:01');
    expect(rows[0]?.typed).toBe('2027-03-01T00:00');
    expect(rows[2]?.typed).toBe('2027-x-01');
    // A refused save shows no present value.
    for (const action of DRAFT_ACTIONS) {
      for (const row of typedRows(action, dates, null)) expect(row.present, action).toBeNull();
    }
  });

  it('TC-R1-108-49 (typed rows) the posts, the fees and the edit window', () => {
    const posts = typedRows(
      'posts',
      { rows: '4', 'post-3-code': 'new', 'post-0-total': 'abc' },
      BASIC,
    );
    expect(posts).toHaveLength(16);
    expect(posts[3]).toEqual({ label: 'Post 1: total', present: '100', typed: 'abc' });
    expect(posts[12]).toEqual({ label: 'Post 4: code', present: '', typed: 'new' });
    // A post that another person added is there too.
    expect(typedRows('posts', { rows: '1' }, BASIC)).toHaveLength(12);

    const fees = typedRows(
      'fees',
      { rows: '1', 'fees-enabled': 'false', 'fee-0-id': 'fee_sc_st', 'fee-0-applicationFee': '5' },
      BASIC,
    );
    expect(fees.map((row) => [row.present, row.typed])).toEqual([
      ['Yes', 'No'],
      ['23', ''],
      ['0', '5'],
      ['20.50', ''],
    ]);
    const none = typedRows(
      'edit-window',
      { 'edit-window-enabled': 'true', 'edit-window-maxEdits': 'x' },
      { ...BASIC, editWindow: null },
    );
    expect(none.map((row) => [row.present, row.typed])).toEqual([
      ['No', 'Yes'],
      ['', ''],
      ['', ''],
      ['', 'x'],
    ]);
  });
});

describe('the outcomes and the closed lists', () => {
  const answer = (status: number, body: unknown = null): PostAnswer => ({ status, body });
  const refused = (status: number, code: string): PostAnswer => answer(status, { error: code });

  it('TC-R1-108-55 (outcome) the answer to a save', () => {
    for (const action of ['names', 'dates', 'edit-window', 'posts', 'fees'] as const) {
      const outcome = draftOutcome(action, answer(200, {}));
      expect(outcome).toEqual({ kind: 'notice', notice: `${action}-saved` });
    }
    expect(draftOutcome('discard', answer(200, {}))).toEqual({
      kind: 'notice',
      notice: 'discarded',
    });
    const cases: [PostAnswer, unknown][] = [
      [refused(409, 'config_draft_changed'), { kind: 'conflict' }],
      [refused(409, 'config_draft_closed'), { kind: 'notice', notice: 'closed' }],
      [refused(400, 'invalid_body'), { kind: 'refused' }],
      [refused(413, 'payload_too_large'), { kind: 'refused' }],
      [refused(422, 'config_draft_invalid'), { kind: 'refused' }],
      [answer(401), { kind: 'session-ended' }],
      [answer(403), { kind: 'no-access' }],
      [answer(404), { kind: 'not-found' }],
      [refused(409, 'other'), { kind: 'failed', status: 500 }],
      [answer(500), { kind: 'failed', status: 500 }],
      [answer(503), { kind: 'failed', status: 503 }],
      [{ network: true }, { kind: 'failed', status: 503 }],
    ];
    for (const [given, expected] of cases) {
      expect(draftOutcome('names', given), JSON.stringify(given)).toEqual(expected);
    }
  });

  it('TC-R1-108-105 (outcome) an old second factor is not "no access"', () => {
    expect(draftOutcome('send', refused(403, 'second_factor_required'))).toEqual({
      kind: 'code-needed',
    });
    expect(draftOutcome('send', refused(403, 'forbidden'))).toEqual({ kind: 'no-access' });
  });

  it('TC-R1-108-72 (console) the answers to the matrix, the accept, the send, the cancel and the move', () => {
    for (const action of ['seat-matrix', 'accept', 'send', 'cancel', 'next-version'] as const) {
      const notice = `${action}-saved` as const;
      expect(draftOutcome(action, answer(200, {}))).toEqual({ kind: 'notice', notice });
      expect(readDraftNotice({ notice })).toBe(notice);
      expect(draftOutcome(action, refused(422, 'config_draft_invalid'))).toEqual({
        kind: 'refused',
      });
    }
    for (const [action, status, code, expected] of [
      ['accept', 422, 'config_draft_not_acceptable', { refusal: 'not_acceptable' }],
      ['accept', 422, 'config_draft_result_unknown', { refusal: 'result_unknown' }],
      ['send', 422, 'config_draft_not_passed', { refusal: 'not_passed' }],
      ['send', 429, 'config_draft_send_limit', { refusal: 'send_limit' }],
    ] as const) {
      expect(draftOutcome(action, refused(status, code)), code).toEqual({
        kind: 'refused',
        ...expected,
      });
    }
    // The text of a start is not the text of a save.
    expect(draftOutcome('start', refused(409, 'drive_exists'))).toEqual({
      kind: 'start-error',
      error: 'drive_exists',
    });
    expect(draftOutcome('next-version', refused(409, 'drive_exists'))).toEqual({
      kind: 'notice',
      notice: 'drive-exists',
    });
  });

  it('TC-R1-108-55 (start) the answer to a start', () => {
    expect(draftOutcome('start', answer(201, { id: ID }))).toEqual({
      kind: 'open',
      id: ID,
      notice: 'started',
    });
    expect(
      draftOutcome('start', answer(409, { error: 'config_draft_exists', draftId: ID })),
    ).toEqual({ kind: 'open', id: ID, notice: 'exists' });
    for (const bad of [
      answer(201, { id: '../x' }),
      answer(409, { error: 'config_draft_exists', draftId: '//evil.example' }),
      answer(201),
    ]) {
      expect(draftOutcome('start', bad)).toEqual({ kind: 'failed', status: 500 });
    }
    for (const [status, code, expected] of [
      [404, 'version_not_found', 'version_not_found'],
      [409, 'drive_exists', 'drive_exists'],
      [409, 'config_draft_open_limit', 'open_limit'],
      [422, 'config_draft_code_invalid', 'code_invalid'],
      [422, 'test_candidates_missing', 'test_candidates_missing'],
      [429, 'config_draft_day_limit', 'day_limit'],
    ] as const) {
      expect(draftOutcome('start', refused(status, code)), code).toEqual({
        kind: 'start-error',
        error: expected,
      });
      expect(readDraftStartError({ error: expected })).toBe(expected);
      expect(DRAFT_TEXT.startErrors[expected]).not.toBe('');
    }
    expect(draftOutcome('start', refused(404, 'not_found'))).toEqual({ kind: 'not-found' });
    expect(draftOutcome('start', refused(429, 'too_many'))).toEqual({
      kind: 'failed',
      status: 500,
    });
  });

  it('TC-R1-108-55 (query) only a key of the closed list is a notice or an error', () => {
    expect(readDraftNotice({ notice: 'names-saved' })).toBe('names-saved');
    expect(readDraftNotice({ notice: 'started' })).toBe('started');
    for (const bad of ['', 'x', 'constructor', ['started', 'started'], undefined]) {
      expect(readDraftNotice({ notice: bad })).toBeUndefined();
      expect(readDraftStartError({ error: bad })).toBeUndefined();
    }
  });

  it('TC-R1-108-55 (role) only a super admin has the write controls', () => {
    const me = (role: string) => ({ role, permissions: [] });
    expect(canWriteDrafts(me('super_admin'))).toBe(true);
    expect(canWriteDrafts(me('prb_admin'))).toBe(false);
    expect(canWriteDrafts(undefined)).toBe(false);
  });
});

describe('the text of a request', () => {
  const NOW = new Date('2026-12-25T10:12:30.000Z');
  const REQUEST: SendRequest = {
    id: ID,
    state: 'queued',
    version: 2,
    requestedBy: { id: 'sa1', name: 'RINA DAS' },
    requestedAt: '2026-12-25T10:00:00.000Z',
    finishedAt: null,
    resultCode: null,
    expectedVersion: null,
    versionStored: false,
  };
  const open = 'The draft is open again. Nothing is recorded.';
  const all = (change: Partial<SendRequest>): string => {
    const { title, texts } = requestText({ ...REQUEST, ...change }, NOW);
    return [title, ...texts].join(' ');
  };

  it('TC-R1-108-116 (text) each result code has its own text: what, what next and who', () => {
    const codes = [
      'draft_not_sent',
      'content_too_large',
      'content_changed',
      'requester_not_allowed',
      'drive_code_reserved',
      'not_editable_changed',
      'invalid_config',
      'test_candidates_missing',
      'test_candidates_failed',
      'check_timeout',
      'drive_not_found',
      'drive_not_ready',
      'version_conflict',
      'version_gap',
      'too_many_attempts',
    ];
    expect(Object.keys(DRAFT_TEXT.requestResults).sort()).toEqual([...codes].sort());
    const whats = Object.values(DRAFT_TEXT.requestResults).map((text) => text.what);
    expect(new Set(whats).size).toBe(codes.length);
    for (const [code, { what, next, who }] of Object.entries(DRAFT_TEXT.requestResults)) {
      for (const state of ['refused', 'failed'] as const) {
        const text = all({ state, resultCode: code });
        for (const part of [what, next, who, open]) expect(text, code).toContain(part);
        expect(text).not.toContain(code);
        expect(text).not.toContain('undefined');
      }
    }
    expect(all({ state: 'refused', resultCode: 'version_gap', expectedVersion: 4 })).toContain(
      'The next version of the drive is 4.',
    );
  });

  it('TC-R1-108-116 (text, unknown) a code that the console does not know gives the request ID', () => {
    for (const resultCode of ['new_code', 'constructor', null]) {
      const text = all({ state: 'failed', resultCode });
      expect(text).toContain(
        'The draft was not recorded. Give the request ID to the technical team.',
      );
      expect(text).toContain(ID);
      expect(text).toContain(open);
      expect(text).not.toMatch(/new_code|constructor|function/);
    }
  });

  it('TC-R1-108-116 (text, wait) a waiting request has the time of the send and the wait time', () => {
    expect(all({})).toContain('Waits for 12 minutes');
    expect(all({})).toContain('25 December 2026, 3:30:00 pm IST');
    expect(all({ requestedAt: '2026-12-25T10:11:00.000Z' })).toContain('Waits for 1 minute.');
    // The clock of the console can be behind the clock of the database.
    for (const requestedAt of ['2026-12-25T10:12:20.000Z', '2026-12-25T10:13:00.000Z']) {
      expect(all({ requestedAt })).toContain('Waits for less than 1 minute');
    }
    for (const state of ['queued', 'running', 'recorded', 'cancelled'] as const) {
      expect(all({ state })).not.toContain(open);
    }
    expect(all({ state: 'recorded' })).toContain('Version 2 is recorded');
  });
});
