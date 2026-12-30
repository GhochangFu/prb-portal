import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allows } from '@prb/staff/catalogue';
import { describe, expect, it, vi } from 'vitest';
import { formatIst } from '../lib/audit-view.js';
import {
  backHref,
  countText,
  decisionWord,
  DUPLICATE_ACTIONS,
  duplicateNotice,
  type DuplicatePairAnswer,
  formatBirthDate,
  formErrorText,
  pairActions,
  pairRows,
  queueFields,
  queueHref,
  queueQuery,
  queueState,
  readFormError,
  readPairNotice,
  REASON_MAX,
  reasonCodeError,
  reasonCodeWord,
  reasonError,
  scoreText,
  stateWord,
  UNLINK_CODES,
} from '../lib/duplicate-view.js';
import { DUPLICATE_TEXT } from '../lib/messages.js';
import type { MeLike } from '../lib/navigation.js';

// A spy that calls the real function: the pair page must use allows() of @prb/staff, not a second
// copy of the rules.
vi.mock('@prb/staff/catalogue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@prb/staff/catalogue')>();
  return { ...real, allows: vi.fn(real.allows) };
});

function grant(
  code: string,
  driveCode: string | null,
  revokedAt: string | null = null,
): MeLike['permissions'][number] {
  return { code, driveCode, boardCode: null, venueCode: null, revokedAt };
}

const SA1: MeLike = { role: 'super_admin', permissions: [] };
const PA1: MeLike = { role: 'prb_admin', permissions: [] };
const PU4: MeLike = { role: 'prb_user', permissions: [grant('duplicate.check', null)] };
// The /me answer of PU7 has no permission: its only grant is revoked.
const PU7: MeLike = { role: 'prb_user', permissions: [] };

const BAD_FILTER = 'The filter is not valid. Check the values and try again.';
// A cursor text of the valid form (the form of the admin group: base64url, '.', 16 hex digits).
const K = 'djJ8b3BlbnwhfDd8MjAyNi0xMi0wOFQxMDowMDowMC4wMDBafA.0123456789abcdef';

const PAIR: DuplicatePairAnswer = {
  id: '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11',
  status: 'open',
  detectedAt: '2026-12-15T09:00:00.000Z',
  score: 92,
  fields: { name: true, dateOfBirth: true, fatherName: true, motherName: true },
  accounts: [
    {
      registrationNo: 'WBP2600000001',
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
    },
    {
      registrationNo: 'WBP2600000002',
      name: 'ANANYA MANDAL',
      dateOfBirth: '2003-08-14',
      fatherName: 'SUBRATA MANDAL',
      motherName: 'MITA MONDAL',
    },
  ],
  decision: null,
  unlink: null,
  reopened: false,
};

// Every text of DUPLICATE_TEXT, the texts of its functions with sample values too.
function allTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    return allTexts((value as (...args: unknown[]) => unknown)('1', '2'));
  }
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(allTexts);
  return [];
}

describe('the functions of the duplicate pages', () => {
  it('TC-R1-26-04 the actions of the pair page follow allows() and the status', () => {
    vi.mocked(allows).mockClear();
    const cases: [MeLike, string, string[]][] = [
      [SA1, 'open', ['confirm', 'refuse']],
      [SA1, 'duplicate', ['unlink']],
      [SA1, 'not_duplicate', []],
      [PA1, 'open', []],
      [PA1, 'duplicate', ['unlink']],
      [PU4, 'open', ['confirm', 'refuse']],
      [PU4, 'duplicate', []],
      [PU7, 'open', []],
      [SA1, 'merged', []],
    ];
    for (const [me, status, expected] of cases) {
      expect(pairActions(me, status), `${me.role} ${status}`).toEqual(expected);
    }
    expect(vi.mocked(allows)).toHaveBeenCalledWith(
      'super_admin',
      expect.any(Array),
      'duplicate.check',
      { kind: 'all' },
    );
    expect(vi.mocked(allows)).toHaveBeenCalledWith(
      'prb_admin',
      expect.any(Array),
      'duplicate.unlink',
      { kind: 'all' },
    );
    expect(pairActions(undefined, 'open')).toEqual([]);
    expect(DUPLICATE_ACTIONS).toEqual(['confirm', 'refuse', 'unlink']);
  });

  it('TC-R1-26-50 the query of /duplicates gives the API query or the filter error', () => {
    const api = (params: Record<string, string | string[] | undefined>) => {
      const result = queueQuery(params);
      return 'api' in result ? result.api : result;
    };
    // (a) to (c)
    expect(api({})).toStrictEqual({ status: 'open' });
    expect(api({ status: 'duplicate', drive: 'kpsi26', age: '30' })).toStrictEqual({
      status: 'duplicate',
      drive: 'kpsi26',
      olderThanDays: '30',
    });
    expect(api({ age: '7', cursor: K })).toStrictEqual({
      status: 'open',
      olderThanDays: '7',
      cursor: K,
    });
    // (d) to (g)
    for (const params of [
      { age: '14' },
      { status: 'merged' },
      { drive: 'KPSI26' },
      { drive: ['kpsi26', 'wbpc26'] },
    ]) {
      expect(queueQuery(params), JSON.stringify(params)).toStrictEqual({ error: BAD_FILTER });
    }
    // (h) an empty select value is "any".
    expect(api({ age: '', drive: '' })).toStrictEqual({ status: 'open' });
    // A cursor of a bad form, and a key that is not known (ignored, not sent).
    expect(queueQuery({ cursor: "x' or 1=1" })).toStrictEqual({ error: BAD_FILTER });
    expect(queueQuery({ cursor: 'K' })).toStrictEqual({ error: BAD_FILTER });
    expect(api({ limit: '5', foo: 'bar' })).toStrictEqual({ status: 'open' });
    // The page values.
    expect(queueQuery({ status: 'duplicate', drive: 'kpsi26', age: '30' })).toMatchObject({
      page: { status: 'duplicate', drive: 'kpsi26', age: '30', cursor: null },
    });
    // The links.
    expect(queueHref({ status: 'open', drive: null, age: null })).toBe('/duplicates');
    expect(queueHref({ status: 'open', drive: 'kpsi26', age: '7' })).toBe(
      '/duplicates?status=open&drive=kpsi26&age=7',
    );
    expect(queueHref({ status: 'not_duplicate', drive: null, age: null }, K)).toBe(
      `/duplicates?status=not_duplicate&cursor=${K}`,
    );
    expect(backHref('http://127.0.0.1:3102/duplicates?age=7')).toBe(
      '/duplicates?status=open&age=7',
    );
    expect(backHref(null)).toBe('/duplicates');
    expect(backHref('http://127.0.0.1:3102/audit-log?age=7')).toBe('/duplicates');
    expect(backHref('http://127.0.0.1:3102/duplicates?age=14')).toBe('/duplicates');
    expect(backHref('not a url')).toBe('/duplicates');
  });

  it('TC-R1-26-51 the state words, the reason code words, the times and the count text', () => {
    expect([
      stateWord('open'),
      stateWord('duplicate'),
      stateWord('not_duplicate'),
      stateWord('not_duplicate', true),
      stateWord('merged'),
    ]).toEqual([
      'Open',
      'Same person (linked)',
      'Not the same person',
      'Not the same person (unlinked)',
      'Unknown',
    ]);
    expect(
      ['different_person', 'wrong_decision', 'data_entry_error', 'other', 'x'].map(reasonCodeWord),
    ).toEqual(['Different persons', 'Wrong decision', 'Data entry error', 'Other', 'Unknown']);
    expect([decisionWord('duplicate'), decisionWord('not_duplicate'), decisionWord('x')]).toEqual([
      'Same person',
      'Not the same person',
      'Unknown',
    ]);
    expect(formatIst('2026-12-15T10:00:00.000Z')).toBe('15 Dec 2026, 15:30:00 IST');
    expect(formatIst('2026-12-15T18:29:59.999Z')).toBe('15 Dec 2026, 23:59:59 IST');
    expect(formatBirthDate('2003-08-14')).toBe('14 Aug 2003');
    expect(scoreText(92)).toBe('92 of 100');
    expect([0, 1, 120, 123456].map(countText)).toEqual([
      '0 pairs match these filters.',
      '1 pair matches these filters.',
      '120 pairs match these filters.',
      '1,23,456 pairs match these filters.',
    ]);
  });

  it('TC-R1-26-52 the rows of the pair table have only the fields of the match rule', () => {
    // (a)
    const rows = pairRows(PAIR);
    expect(rows.map((r) => [r.label, r.cells[0].text, r.cells[1].text, r.match])).toEqual([
      ['Registration number', 'WBP2600000001', 'WBP2600000002', 'Not compared'],
      ['Name', 'ANANYA MONDAL', 'ANANYA MANDAL', 'Yes'],
      ['Date of birth', '14 Aug 2003', '14 Aug 2003', 'Yes'],
      ["Father's name", 'SUBRATA MONDAL', 'SUBRATA MANDAL', 'Yes'],
      ["Mother's name", 'MITA MONDAL', 'MITA MONDAL', 'Yes'],
    ]);
    expect(rows.map((r) => r.key)).toEqual([
      'registrationNo',
      'name',
      'dateOfBirth',
      'fatherName',
      'motherName',
    ]);
    // Each cell is a plain text.
    for (const row of rows) {
      for (const cell of row.cells) expect(typeof cell.text).toBe('string');
    }
    // (b)
    const second = PAIR.accounts[1];
    const noFather = pairRows({
      ...PAIR,
      fields: { ...PAIR.fields, fatherName: false },
      accounts: [PAIR.accounts[0], { ...second, fatherName: null }],
    }).find((r) => r.key === 'fatherName');
    expect(noFather).toEqual({
      key: 'fatherName',
      label: "Father's name",
      cells: [{ text: 'SUBRATA MONDAL' }, { text: 'Not given' }],
      match: 'No',
    });
    // (c)
    const names = pairRows({
      ...PAIR,
      accounts: [
        { ...PAIR.accounts[0], name: 'রহিম শেখ', fatherName: 'ABDUL KARIM' },
        { ...second, name: 'RAHIM SHEIKH', fatherName: 'ABDUL KARIM' },
      ],
    }).find((r) => r.key === 'name');
    expect(names?.cells).toEqual([{ text: 'রহিম শেখ', lang: 'bn' }, { text: 'RAHIM SHEIKH' }]);
  });

  it('TC-R1-26-53 each answer of the admin group gives a notice, a form error or a plain page', () => {
    const cases: [
      Parameters<typeof duplicateNotice>[0],
      Parameters<typeof duplicateNotice>[1],
      unknown,
    ][] = [
      [
        'confirm',
        { status: 200, body: { id: PAIR.id, status: 'duplicate' } },
        { kind: 'notice', notice: 'confirmed' },
      ],
      [
        'refuse',
        { status: 200, body: { id: PAIR.id, status: 'not_duplicate' } },
        { kind: 'notice', notice: 'refused' },
      ],
      [
        'unlink',
        { status: 200, body: { stillLinked: false } },
        { kind: 'notice', notice: 'unlinked' },
      ],
      [
        'unlink',
        { status: 200, body: { stillLinked: true } },
        { kind: 'notice', notice: 'unlinked-still-linked' },
      ],
      [
        'confirm',
        { status: 409, body: { error: 'duplicate_already_decided' } },
        { kind: 'notice', notice: 'already-decided' },
      ],
      [
        'unlink',
        { status: 409, body: { error: 'duplicate_not_linked' } },
        { kind: 'notice', notice: 'not-linked' },
      ],
      [
        'refuse',
        { status: 422, body: { error: 'reason_required' } },
        { kind: 'form-error', error: 'reason_required' },
      ],
      [
        'confirm',
        { status: 422, body: { error: 'reason_too_long' } },
        { kind: 'form-error', error: 'reason_too_long' },
      ],
      [
        'unlink',
        { status: 422, body: { error: 'reason_code_invalid' } },
        { kind: 'form-error', error: 'reason_code_invalid' },
      ],
      ['confirm', { status: 401, body: { error: 'unauthorized' } }, { kind: 'session-ended' }],
      ['confirm', { status: 403, body: { error: 'forbidden' } }, { kind: 'no-access' }],
      ['confirm', { status: 404, body: { error: 'duplicate_not_found' } }, { kind: 'not-found' }],
      ['confirm', { status: 500, body: { error: 'internal_error' } }, { kind: 'failed' }],
      ['confirm', { status: 503, body: null }, { kind: 'failed' }],
      ['confirm', { status: 409, body: { error: 'zz_zz' } }, { kind: 'failed' }],
      ['confirm', { network: true }, { kind: 'failed' }],
      [
        'unlink',
        { status: 200, body: { stillLinked: 'true' } },
        { kind: 'notice', notice: 'unlinked' },
      ],
      ['confirm', { status: 422, body: { error: 'toString' } }, { kind: 'failed' }],
    ];
    for (const [action, answer, expected] of cases) {
      expect(duplicateNotice(action, answer), `${action} ${JSON.stringify(answer)}`).toEqual(
        expected,
      );
    }
    expect(
      (['reason_required', 'reason_too_long', 'reason_code_invalid'] as const).map(formErrorText),
    ).toEqual([
      'Enter the reason',
      'The reason must be 1000 characters or fewer',
      'Select a reason code',
    ]);
    expect(DUPLICATE_TEXT.notFound).toBe('Duplicate pair not found');
    expect(DUPLICATE_TEXT.actionFailed).toBe('The action cannot be done now. Try again later.');
    const texts = allTexts(DUPLICATE_TEXT);
    expect(texts.length).toBeGreaterThan(50);
    for (const text of texts) {
      expect(text).not.toMatch(/duplicate_|reason_|_invalid|internal_error|bad_request/);
    }
    // The notice and the form error of the query of a pair page: only the closed lists.
    expect(readPairNotice({ notice: 'confirmed' })).toBe('confirmed');
    expect(readPairNotice({ notice: 'unlinked-still-linked' })).toBe('unlinked-still-linked');
    expect(readPairNotice({ notice: '<b>x</b>' })).toBeUndefined();
    expect(readPairNotice({})).toBeUndefined();
    expect(
      readFormError({ form: 'unlink', error: ['reason_code_invalid', 'reason_required'] }),
    ).toEqual({
      form: 'unlink',
      errors: ['reason_code_invalid', 'reason_required'],
    });
    expect(readFormError({ form: 'confirm', error: 'reason_too_long' })).toEqual({
      form: 'confirm',
      errors: ['reason_too_long'],
    });
    expect(readFormError({ form: 'merge', error: 'reason_required' })).toBeUndefined();
    expect(readFormError({ form: 'confirm', error: 'internal_error' })).toBeUndefined();
    expect(readFormError({ form: 'confirm' })).toBeUndefined();
    expect(
      readFormError({
        form: 'confirm',
        error: ['reason_required', 'reason_required', 'reason_too_long'],
      }),
    ).toBeUndefined();
  });

  it('TC-R1-26-55 the reason check counts code points, and the reason code check uses the closed list', () => {
    expect(REASON_MAX).toBe(1000);
    const reasons = [
      '',
      '   ',
      'x',
      'a'.repeat(1000),
      'a'.repeat(1001),
      'কি'.repeat(500),
      `${'কি'.repeat(499)}ক`,
      'কি'.repeat(501),
      '😀'.repeat(1000),
    ];
    expect(reasons.map(reasonError)).toEqual([
      'reason_required',
      'reason_required',
      null,
      null,
      'reason_too_long',
      null,
      null,
      'reason_too_long',
      null,
    ]);
    expect(
      ['', 'different_person', 'other', 'DIFFERENT_PERSON', 'toString', '__proto__'].map(
        reasonCodeError,
      ),
    ).toEqual([
      'reason_code_invalid',
      null,
      null,
      'reason_code_invalid',
      'reason_code_invalid',
      'reason_code_invalid',
    ]);
    // The list of the console is the list of @prb/duplicates (the console does not import it).
    const store = readFileSync(
      fileURLToPath(new URL('../../../packages/duplicates/src/store.ts', import.meta.url)),
      'utf8',
    );
    const list = /UNLINK_REASON_CODES = \[([^\]]*)\]/.exec(store)?.[1];
    expect(list).toBeDefined();
    const codes = Array.from((list ?? '').matchAll(/'([a-z_]+)'/g), (m) => m[1]);
    expect(codes.length).toBeGreaterThan(0);
    expect([...UNLINK_CODES]).toEqual(codes);
  });

  it('TC-R1-26-83 (unit) the queue state of a pair page query: only the parsed values; the back link uses the query first, then the Referer', () => {
    const K = `${'A'.repeat(20)}.0123456789abcdef`;
    // (a) valid values: the fields of queueHref, in its order.
    expect(queueFields(queueState({ age: '7', status: 'open' }))).toEqual([
      ['status', 'open'],
      ['age', '7'],
    ]);
    expect(
      queueFields(queueState({ status: 'duplicate', drive: 'kpsi26', age: '30', cursor: K })),
    ).toEqual([
      ['status', 'duplicate'],
      ['drive', 'kpsi26'],
      ['age', '30'],
      ['cursor', K],
    ]);
    // Each invalid value is dropped; the valid values stay.
    expect(queueFields(queueState({ status: 'x', age: '7' }))).toEqual([
      ['status', 'open'],
      ['age', '7'],
    ]);
    expect(queueFields(queueState({ drive: '//evil.example', status: 'not_duplicate' }))).toEqual([
      ['status', 'not_duplicate'],
    ]);
    // (b) only hostile values, (c) a key 2 times, no value, the default: no field.
    for (const params of [
      {
        drive: '//evil.example',
        status: 'x',
        age: 'https://evil.example/',
        cursor: 'a\r\nSet-Cookie: x=1',
      },
      { status: 'https://evil.example/duplicates?status=open' },
      { drive: 'kpsi26\r\nLocation: //evil.example' },
      { status: ['open', 'duplicate'], age: ['7', '30'] },
      { status: 'open' },
      { notice: 'confirmed', form: 'confirm', error: 'reason_required' },
      {},
    ]) {
      expect(queueState(params), JSON.stringify(params)).toBeNull();
      expect(queueFields(queueState(params))).toEqual([]);
    }

    // The back link: the query of the pair page first, the Referer second, else /duplicates.
    const referer = 'http://127.0.0.1:3102/duplicates?status=duplicate';
    expect(backHref(referer, { notice: 'confirmed', status: 'open', age: '7' })).toBe(
      '/duplicates?status=open&age=7',
    );
    expect(backHref(null, { notice: 'confirmed', drive: 'kpsi26' })).toBe(
      '/duplicates?status=open&drive=kpsi26',
    );
    expect(backHref(referer, { notice: 'confirmed' })).toBe('/duplicates?status=duplicate');
    expect(backHref(referer, { drive: '//evil.example' })).toBe('/duplicates?status=duplicate');
    expect(backHref(null, { notice: 'confirmed', drive: '//evil.example' })).toBe('/duplicates');
    expect(backHref(null, {})).toBe('/duplicates');
  });
});
