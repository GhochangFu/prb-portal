// The pure functions of the master data pages (R1-107 Task 7): the query of a list, the links, the
// form errors, the outcome of an answer of the admin group, and the rights of the reader.
import { MASTER_CODE_PATTERN, STATE_CODE_PATTERN } from '@prb/profile';
import { describe, expect, it } from 'vitest';
import type { ActAnswer } from '../lib/hold-view.js';
import {
  addValuesOf,
  canChangeMasters,
  MASTER_LIST_KEYS,
  MASTER_LIST_META,
  masterFormErrors,
  masterFormErrorText,
  masterListHref,
  masterListOf,
  masterOutcome,
  masterQuery,
  masterRowHref,
  readMasterFormError,
  readMasterFormErrors,
  readMasterNotice,
  type MasterAction,
  type MasterQuery,
} from '../lib/master-view.js';

const NUL = String.fromCharCode(0);
const NO_QUERY: MasterQuery = { q: '', parent: '', active: '', cursor: '' };
const CURSOR = `${'a'.repeat(20)}.0123456789abcdef`;
const ACTIONS: readonly MasterAction[] = ['add', 'names', 'active', 'unit'];

const refused = (status: number, error: string): ActAnswer => ({ status, body: { error } });

describe('the lists', () => {
  it('TC-R1-107-63 (view) the 5 lists have the code patterns of @prb/profile', () => {
    expect(MASTER_LIST_KEYS).toEqual([
      'states',
      'commissionerates',
      'districts',
      'subdivisions',
      'police-stations',
    ]);
    for (const key of MASTER_LIST_KEYS) {
      const meta = MASTER_LIST_META[key];
      const pattern = key === 'states' ? STATE_CODE_PATTERN : MASTER_CODE_PATTERN;
      expect(meta.key).toBe(key);
      expect(meta.codePattern.source, key).toBe(pattern.source);
      expect(meta.codePattern.flags, key).toBe(pattern.flags);
      expect(meta.hasUnit, key).toBe(key === 'police-stations');
    }
    expect(MASTER_LIST_KEYS.map((key) => MASTER_LIST_META[key].parent)).toEqual([
      null,
      null,
      null,
      'districts',
      'subdivisions',
    ]);
    expect(MASTER_LIST_KEYS.map((key) => MASTER_LIST_META[key].label)).toEqual([
      'States',
      'Commissionerates',
      'Districts',
      'Subdivisions',
      'Police stations',
    ]);
  });

  it('TC-R1-107-63 (view) masterListOf knows only the 5 names', () => {
    expect(masterListOf('police-stations')).toBe('police-stations');
    for (const value of ['', 'States', 'police_station', 'candidate_profile', '__proto__']) {
      expect(masterListOf(value), value).toBeUndefined();
    }
  });
});

describe('the query of a list', () => {
  it('TC-R1-107-63 (view) masterQuery reads the filters and the cursor', () => {
    expect(masterQuery('districts', {})).toEqual({ ok: true, query: NO_QUERY });
    // An empty value is no filter.
    expect(masterQuery('subdivisions', { q: '', parent: '', active: '', cursor: '' })).toEqual({
      ok: true,
      query: NO_QUERY,
    });
    expect(
      masterQuery('police-stations', { q: 'zp', parent: 'TS11', active: 'true', cursor: CURSOR }),
    ).toEqual({ ok: true, query: { q: 'zp', parent: 'TS11', active: 'true', cursor: CURSOR } });
    expect(masterQuery('states', { active: 'false' })).toEqual({
      ok: true,
      query: { ...NO_QUERY, active: 'false' },
    });
    // The text is put in NFC, and the limit is 100 code points.
    expect(masterQuery('states', { q: '\u0995\u09C7\u09BE' })).toEqual({
      ok: true,
      query: { ...NO_QUERY, q: '\u0995\u09CB' },
    });
    expect(masterQuery('states', { q: '😀'.repeat(100) }).ok).toBe(true);
    // Signs of SQL are normal text.
    expect(masterQuery('states', { q: "%_\\ ' or 1=1 --" }).ok).toBe(true);
  });

  it('TC-R1-107-63 (view) masterQuery refuses each other query', () => {
    const bad: Record<string, string | string[]>[] = [
      { q: ['a', 'b'] },
      { q: 'a'.repeat(101) },
      { q: `a${NUL}b` },
      { sort: 'code' },
      { limit: '5' },
      { parent: 'ts11' },
      { parent: ['TS11', 'TS12'] },
      { active: '1' },
      { active: ['true', 'true'] },
      { cursor: 'abc' },
      { cursor: `${CURSOR}0` },
    ];
    for (const params of bad) {
      expect(masterQuery('police-stations', params), JSON.stringify(params)).toEqual({ ok: false });
    }
    // A list with no parent has no key `parent`.
    for (const list of ['states', 'commissionerates', 'districts'] as const) {
      expect(masterQuery(list, { parent: 'TD1' }), list).toEqual({ ok: false });
    }
  });

  it('TC-R1-107-63 (view) the links keep the filters and have only the values that are set', () => {
    expect(masterListHref('districts', NO_QUERY)).toBe('/master-data/districts');
    expect(
      masterListHref('police-stations', {
        q: 'a b',
        parent: 'TS11',
        active: 'false',
        cursor: CURSOR,
      }),
    ).toBe(`/master-data/police-stations?q=a+b&parent=TS11&active=false&cursor=${CURSOR}`);
    expect(masterRowHref('states', 'IN-WB')).toBe('/master-data/states/IN-WB');
  });
});

describe('the rights of the reader', () => {
  it('TC-R1-107-63 (view) only a super admin has the change controls', () => {
    const forged = {
      code: 'master.manage',
      driveCode: null,
      boardCode: null,
      venueCode: null,
      revokedAt: null,
    };
    expect(canChangeMasters({ role: 'super_admin', permissions: [] })).toBe(true);
    expect(canChangeMasters({ role: 'prb_admin', permissions: [] })).toBe(false);
    expect(canChangeMasters({ role: 'prb_admin', permissions: [forged] })).toBe(false);
    expect(canChangeMasters({ role: 'prb_user', permissions: [] })).toBe(false);
    expect(canChangeMasters(undefined)).toBe(false);
  });
});

describe('the checks of a form before the call', () => {
  const GOOD = {
    code: 'TP113',
    parent: 'TS11',
    unit: '17',
    nameEn: 'New PS',
    nameBn: 'নতুন থানা',
    reason: 'Order 12',
  };

  it('TC-R1-107-63 (view) masterFormErrors gives the errors in the order of the fields', () => {
    expect(masterFormErrors('police-stations', 'add', GOOD)).toEqual([]);
    expect(masterFormErrors('police-stations', 'add', { ...GOOD, unit: '' })).toEqual([]);
    expect(
      masterFormErrors('police-stations', 'add', {
        code: 'tp113',
        parent: '',
        unit: 'x y',
        nameEn: ' ',
        nameBn: 'ক'.repeat(101),
        reason: '  ',
      }),
    ).toEqual([
      'master_code_invalid',
      'master_parent_unknown',
      'master_commissionerate_unknown',
      'name_en_invalid',
      'name_bn_invalid',
      'reason_required',
    ]);
    // Only the fields of the list and of the action count.
    const bare = { ...GOOD, parent: '', unit: '' };
    expect(masterFormErrors('districts', 'add', bare)).toEqual([]);
    expect(masterFormErrors('states', 'add', bare)).toEqual(['master_code_invalid']);
    expect(masterFormErrors('states', 'add', { ...bare, code: 'IN-TR' })).toEqual([]);
    const none = { code: '', parent: '', unit: '', nameEn: '', nameBn: '', reason: 'r' };
    expect(masterFormErrors('districts', 'names', none)).toEqual([
      'name_en_invalid',
      'name_bn_invalid',
    ]);
    expect(masterFormErrors('districts', 'active', none)).toEqual([]);
    expect(masterFormErrors('police-stations', 'unit', none)).toEqual([]);
    // 100 code points in NFC, and 1000 code points of the reason.
    const long = { ...GOOD, nameEn: '😀'.repeat(100), nameBn: 'ো'.repeat(100) };
    expect(masterFormErrors('police-stations', 'names', long)).toEqual([]);
    expect(
      masterFormErrors('police-stations', 'names', { ...GOOD, reason: 'a'.repeat(1001) }),
    ).toEqual(['reason_too_long']);
  });

  it('TC-R1-107-63 (view) addValuesOf keeps the typed values and drops a bad one', () => {
    const empty = { code: '', parent: '', unit: '', nameEn: '', nameBn: '' };
    expect(addValuesOf({})).toEqual(empty);
    const { code, parent, unit, nameEn, nameBn } = GOOD;
    const typed = { code, parent, unit, nameEn, nameBn };
    expect(
      addValuesOf({ ...typed, form: 'add', error: 'reason_required', reason: 'secret' }),
    ).toEqual(typed);
    // A bad code and a long name stay, so the person can correct them.
    expect(addValuesOf({ code: 'td 1', nameEn: 'a'.repeat(101) })).toEqual({
      ...empty,
      code: 'td 1',
      nameEn: 'a'.repeat(101),
    });
    expect(
      addValuesOf({
        code: ['TD1', 'TD2'],
        parent: 'x y',
        unit: "17'",
        nameEn: `a${NUL}`,
        nameBn: 'a'.repeat(201),
      }),
    ).toEqual(empty);
  });
});

describe('the outcome of an answer', () => {
  it('TC-R1-107-63 (view) a good answer gives the notice of the action', () => {
    const row = (active: boolean): ActAnswer => ({ status: 200, body: { row: { active } } });
    expect(masterOutcome('add', { status: 201, body: {} })).toEqual({
      kind: 'notice',
      notice: 'added',
    });
    expect(masterOutcome('names', row(true))).toEqual({ kind: 'notice', notice: 'renamed' });
    expect(masterOutcome('unit', row(true))).toEqual({ kind: 'notice', notice: 'unit' });
    expect(masterOutcome('active', row(true))).toEqual({ kind: 'notice', notice: 'active' });
    expect(masterOutcome('active', row(false))).toEqual({ kind: 'notice', notice: 'inactive' });
    // No row in the answer: the console does not say which state the row has.
    expect(masterOutcome('active', { status: 200, body: null })).toEqual({
      kind: 'failed',
      status: 500,
    });
  });

  it('TC-R1-107-63 (view) each 409 and 422 gives its notice or its field', () => {
    for (const action of ACTIONS) {
      expect(masterOutcome(action, refused(409, 'master_changed'))).toEqual({
        kind: 'notice',
        notice: 'changed',
      });
      expect(masterOutcome(action, refused(409, 'no_change'))).toEqual({
        kind: 'notice',
        notice: 'no-change',
      });
      expect(masterOutcome(action, refused(409, 'master_wb_required')), action).toEqual(
        action === 'active'
          ? { kind: 'form-error', field: 'active', error: 'master_wb_required' }
          : { kind: 'notice', notice: 'load-first' },
      );
      for (const error of ['reason_required', 'reason_too_long']) {
        expect(masterOutcome(action, refused(422, error))).toEqual({
          kind: 'form-error',
          field: 'reason',
          error,
        });
      }
    }
    const cases: [MasterAction, number, string, string][] = [
      ['add', 409, 'master_duplicate', 'code'],
      ['add', 422, 'master_code_invalid', 'code'],
      ['add', 422, 'master_name_invalid', 'nameEn'],
      ['add', 422, 'master_parent_unknown', 'parent'],
      ['add', 422, 'master_commissionerate_unknown', 'unit'],
      ['add', 422, 'master_commissionerate_inactive', 'unit'],
      ['names', 422, 'master_name_invalid', 'nameEn'],
      ['unit', 422, 'master_commissionerate_unknown', 'unit'],
      ['unit', 422, 'master_commissionerate_inactive', 'unit'],
      ['active', 409, 'master_in_use', 'active'],
    ];
    for (const [action, status, error, field] of cases) {
      expect(masterOutcome(action, refused(status, error)), `${action} ${error}`).toEqual({
        kind: 'form-error',
        field,
        error,
      });
    }
  });

  it('TC-R1-107-63 (view) each other answer has a closed kind', () => {
    const cases: [ActAnswer, unknown][] = [
      [refused(401, 'unauthorized'), { kind: 'session-ended' }],
      [refused(403, 'forbidden'), { kind: 'no-access' }],
      [refused(404, 'master_not_found'), { kind: 'not-found' }],
      [{ network: true }, { kind: 'failed', status: 503 }],
      [
        { status: 502, body: null },
        { kind: 'failed', status: 503 },
      ],
      [refused(503, 'masters_busy'), { kind: 'failed', status: 503 }],
      [
        { status: 504, body: null },
        { kind: 'failed', status: 503 },
      ],
      [refused(500, 'internal_error'), { kind: 'failed', status: 500 }],
      [refused(400, 'bad_request'), { kind: 'failed', status: 500 }],
      [refused(409, 'zz_zz'), { kind: 'failed', status: 500 }],
      [refused(422, 'zz_zz'), { kind: 'failed', status: 500 }],
      [
        { status: 422, body: null },
        { kind: 'failed', status: 500 },
      ],
      // A code that the action cannot have.
      [refused(422, 'master_code_invalid'), { kind: 'failed', status: 500 }],
    ];
    for (const [answer, outcome] of cases) {
      expect(masterOutcome('names', answer), JSON.stringify(answer)).toEqual(outcome);
    }
  });
});

describe('the notice and the form errors of a query', () => {
  it('TC-R1-107-63 (view) readMasterNotice knows only the closed list', () => {
    for (const notice of [
      'added',
      'renamed',
      'inactive',
      'active',
      'unit',
      'changed',
      'no-change',
      'load-first',
      'export-failed',
    ]) {
      expect(readMasterNotice(notice)).toEqual({ kind: 'notice', notice });
    }
    for (const value of ['', 'Added', 'constructor', ['added'], undefined, null, 1]) {
      expect(readMasterNotice(value), JSON.stringify(value)).toBeUndefined();
    }
  });

  it('TC-R1-107-63 (view) readMasterFormError gives the field, only for a code of the action', () => {
    expect(readMasterFormError('add', 'master_duplicate')).toEqual({
      field: 'code',
      error: 'master_duplicate',
    });
    expect(readMasterFormError('names', 'name_bn_invalid')).toEqual({
      field: 'nameBn',
      error: 'name_bn_invalid',
    });
    expect(readMasterFormError('active', 'master_in_use')).toEqual({
      field: 'active',
      error: 'master_in_use',
    });
    expect(readMasterFormError('names', 'master_duplicate')).toBeUndefined();
    for (const value of ['', 'constructor', ['reason_required'], undefined, 7]) {
      expect(readMasterFormError('add', value), JSON.stringify(value)).toBeUndefined();
    }
  });

  it('TC-R1-107-63 (view) readMasterFormErrors reads the query of the form of the action', () => {
    const query = { form: 'names', error: ['name_en_invalid', 'reason_required'] };
    expect(readMasterFormErrors('names', query)).toEqual([
      { field: 'nameEn', error: 'name_en_invalid' },
      { field: 'reason', error: 'reason_required' },
    ]);
    expect(readMasterFormErrors('names', { form: 'names', error: 'reason_required' })).toEqual([
      { field: 'reason', error: 'reason_required' },
    ]);
    // Another form, a code that is not known, or a code given 2 times: no error at all.
    expect(readMasterFormErrors('unit', query)).toEqual([]);
    expect(readMasterFormErrors('names', { form: 'names' })).toEqual([]);
    expect(
      readMasterFormErrors('names', { form: 'names', error: ['reason_required', 'x'] }),
    ).toEqual([]);
    expect(
      readMasterFormErrors('names', {
        form: 'names',
        error: ['reason_required', 'reason_required'],
      }),
    ).toEqual([]);
  });

  it('TC-R1-107-63 (view) each form error has a text with no code', () => {
    for (const action of ACTIONS) {
      for (const error of [
        'master_code_invalid',
        'master_duplicate',
        'master_name_invalid',
        'name_en_invalid',
        'name_bn_invalid',
        'master_parent_unknown',
        'master_commissionerate_unknown',
        'master_commissionerate_inactive',
        'reason_required',
        'reason_too_long',
        'master_in_use',
        'master_wb_required',
      ]) {
        const read = readMasterFormError(action, error);
        if (read === undefined) continue;
        const text = masterFormErrorText(read.error);
        expect(text.length, error).toBeGreaterThan(10);
        expect(text, error).not.toContain('_');
      }
    }
  });
});
