// The pure functions of the staff pages (R1-106 Task 2): the permissions to choose from, the check
// before a call, the filter and the search of the list, the usable super admins, the actions that
// a page offers, and the outcome of each answer of the admin group.
import { PERMISSIONS, STAFF_ROLES, checkGrant, type GrantScope } from '@prb/staff/catalogue';
import { describe, expect, it } from 'vitest';
import { STAFF_TEXT } from '../lib/staff-text.js';
import {
  STAFF_ACTIONS,
  STAFF_FORM_ERRORS,
  STAFF_ID,
  STAFF_NOTICES,
  STAFF_REFUSALS,
  filterStaff,
  firstPasswordState,
  grantableCodes,
  isStaffAction,
  listWarning,
  otherRoles,
  readStaffFormErrors,
  readStaffNotice,
  readStaffRefusal,
  scopeFields,
  scopeText,
  searchStaff,
  staffActionHref,
  staffActions,
  staffHref,
  staffListQuery,
  staffOutcome,
  staffRequest,
  staffRows,
  usableSuperAdmins,
  type StaffAccountView,
  type StaffAction,
  type StaffDetailAnswer,
} from '../lib/staff-view.js';

const NOW = Date.parse('2026-12-08T07:00:00.000Z');
const REASON = 'Order 12/2026: new duty';
const at = (ms: number): string => new Date(ms).toISOString();

function account(n: number, values: Partial<StaffAccountView>): StaffAccountView {
  return {
    id: `0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b${String(n).padStart(2, '0')}`,
    email: 'x@prb.example.test',
    name: 'X',
    role: 'super_admin',
    status: 'active',
    totpEnabled: true,
    passwordMustChange: false,
    firstPasswordExpiresAt: null,
    permissions: [],
    ...values,
  };
}

const SA1 = account(1, { email: 'sa1@prb.example.test', name: 'RINA DAS' });
const SA2 = account(2, { email: 'sa2@prb.example.test', name: 'TAPAS GHOSH' });
const SA3 = account(3, { email: 'sa3@prb.example.test', name: 'সৌরভ পাল' });
const PA2 = account(4, {
  email: 'pa2@prb.example.test',
  name: 'MOUSUMI SEN',
  role: 'prb_admin',
  totpEnabled: false,
  passwordMustChange: true,
  firstPasswordExpiresAt: '2026-12-11T07:00:00.000Z',
});
const PU1 = account(5, {
  email: 'pu1@prb.example.test',
  name: 'MITA ROY',
  role: 'prb_user',
  status: 'disabled',
});
const ENDED = account(6, {
  email: 'pa3@prb.example.test',
  name: 'ANITA ROY',
  role: 'prb_admin',
  passwordMustChange: true,
  firstPasswordExpiresAt: at(NOW - 1),
});
const ALL = [SA1, SA3, PA2, PU1, ENDED];

function detail(
  base: StaffAccountView,
  values: Partial<StaffDetailAnswer> = {},
): StaffDetailAnswer {
  return {
    ...base,
    loginLock: { lockedSeconds: 0, failures: 0 },
    openContactRequests: 0,
    ...values,
  };
}

const GRANT = {
  grantId: '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f',
  code: 'helpdesk.search',
  driveCode: 'kpsi26',
  boardCode: null,
  venueCode: null,
};

const FIELDS = { reason: REASON, role: '', code: '', drive: '', board: '', venue: '' };

describe('the links and the action names of the staff pages', () => {
  it('TC-R1-106-23 (links) the ID and the grant ID of a link are in lower case', () => {
    const upper = SA1.id.toUpperCase();
    expect(STAFF_ID.test(upper)).toBe(true);
    expect(STAFF_ID.test('x')).toBe(false);
    expect(staffHref(upper)).toBe(`/staff/${SA1.id}`);
    expect(staffActionHref(upper, 'disable')).toBe(`/staff/${SA1.id}/disable`);
    expect(staffActionHref(upper, 'grant', { code: 'verification.work' })).toBe(
      `/staff/${SA1.id}/grant?code=verification.work`,
    );
    expect(staffActionHref(upper, 'revoke', { grant: GRANT.grantId.toUpperCase() })).toBe(
      `/staff/${SA1.id}/revoke?grant=${GRANT.grantId}`,
    );
  });

  it('TC-R1-106-21 (action) only the 7 actions are known', () => {
    for (const action of STAFF_ACTIONS) expect(isStaffAction(action), action).toBe(true);
    for (const other of ['delete', 'toString', '__proto__', '', 'Disable']) {
      expect(isStaffAction(other), other).toBe(false);
    }
  });
});

describe('the permissions and the scope of a grant', () => {
  it('TC-R1-106-05 a role gets only the permissions that checkGrant accepts', () => {
    expect(grantableCodes('prb_user')).toEqual([
      'helpdesk.search',
      'verification.work',
      'document.check',
      'interview.marks',
      'payment.reconcile',
      'caste_change.review',
      'duplicate.review',
      'duplicate.check',
      'message.search',
    ]);
    expect(grantableCodes('vle_operator')).toEqual(['esahaj.kiosk']);
    expect(grantableCodes('super_admin')).toEqual([]);
    expect(grantableCodes('prb_admin')).toEqual([]);
    expect(grantableCodes('toString')).toEqual([]);

    const none = { driveCode: null, boardCode: null, venueCode: null };
    const probes: GrantScope[] = [
      none,
      { ...none, driveCode: 'd' },
      { ...none, driveCode: 'd', boardCode: 'b' },
      { ...none, driveCode: 'd', venueCode: 'v' },
    ];
    for (const role of STAFF_ROLES) {
      const codes: string[] = grantableCodes(role);
      expect(codes, role).not.toContain('duplicate.read');
      for (const code of Object.keys(PERMISSIONS)) {
        expect(codes.includes(code), `${role} ${code}`).toBe(
          probes.some((scope) => checkGrant(role, code, scope) === null),
        );
      }
    }
  });

  it('TC-R1-106-06 (fields) a permission has only the scope fields that the catalogue gives', () => {
    expect(scopeFields('helpdesk.search')).toEqual({ drive: true, board: false, venue: false });
    expect(scopeFields('verification.work')).toEqual({ drive: true, board: true, venue: true });
    expect(scopeFields('interview.marks')).toEqual({ drive: true, board: false, venue: true });
    expect(scopeFields('duplicate.check')).toEqual({ drive: false, board: false, venue: false });
    expect(scopeFields('esahaj.kiosk')).toEqual({ drive: true, board: false, venue: false });
    for (const code of ['duplicate.read', 'staff.manage', 'toString', '']) {
      expect(scopeFields(code), code).toBeNull();
    }
  });

  it('TC-R1-106-18 (scope) the scope of a grant in words', () => {
    const none = { driveCode: null, boardCode: null, venueCode: null };
    expect(scopeText(none)).toBe('All drives');
    expect(scopeText({ ...none, driveCode: 'kpsi26' })).toBe('Drive kpsi26');
    expect(scopeText({ ...none, driveCode: 'kpc26', boardCode: 'B1' })).toBe(
      'Drive kpc26, board B1',
    );
    expect(scopeText({ ...none, driveCode: 'kpc26', venueCode: 'V1' })).toBe(
      'Drive kpc26, venue V1',
    );
  });

  it('TC-R1-106-07 the scope of a grant is checked before the call', () => {
    const work = { ...FIELDS, code: 'verification.work', drive: 'kpc26' };
    const errorsOf = (fields: Partial<typeof FIELDS>): unknown => {
      const result = staffRequest('grant', { ...work, ...fields });
      return result.ok ? result.body : result.errors;
    };
    expect(errorsOf({ drive: '' })).toEqual(['drive_required']);
    expect(errorsOf({ drive: '  ' })).toEqual(['drive_required']);
    expect(errorsOf({ drive: 'KPC26' })).toEqual(['drive_invalid']);
    expect(errorsOf({ board: 'B'.repeat(33) })).toEqual(['board_invalid']);
    expect(errorsOf({ board: 'B 1' })).toEqual(['board_invalid']);
    expect(errorsOf({ venue: 'V'.repeat(33) })).toEqual(['venue_invalid']);
    expect(errorsOf({ board: 'B1', venue: 'V1' })).toEqual(['board_and_venue']);

    const board32 = 'B'.repeat(32);
    expect(errorsOf({ board: board32 })).toEqual({
      code: 'verification.work',
      driveCode: 'kpc26',
      boardCode: board32,
      reason: REASON,
    });
    expect(errorsOf({ board: ' B1 ' })).toEqual({
      code: 'verification.work',
      driveCode: 'kpc26',
      boardCode: 'B1',
      reason: REASON,
    });
    // An empty field is not in the body: '' never goes to the admin group.
    expect(errorsOf({ board: '', venue: ' ' })).toEqual({
      code: 'verification.work',
      driveCode: 'kpc26',
      reason: REASON,
    });
    // A field that the permission does not have is ignored.
    expect(errorsOf({ code: 'duplicate.check', board: 'B 1' })).toEqual({
      code: 'duplicate.check',
      reason: REASON,
    });
    expect(errorsOf({ code: 'toString' })).toEqual(['permission_unknown']);
    expect(errorsOf({ drive: '', board: 'B 1', venue: 'V 1', reason: ' ' })).toEqual([
      'drive_required',
      'board_invalid',
      'venue_invalid',
      'reason_required',
    ]);
  });

  it('TC-R1-106-22 (check) the reason and the role are checked before the call', () => {
    for (const action of STAFF_ACTIONS.filter((a) => a !== 'grant' && a !== 'role')) {
      expect(staffRequest(action, { ...FIELDS, role: 'x', code: 'y' }), action).toEqual({
        ok: true,
        body: { reason: REASON },
      });
    }
    expect(staffRequest('disable', { ...FIELDS, reason: '   ' })).toEqual({
      ok: false,
      errors: ['reason_required'],
    });
    expect(staffRequest('disable', { ...FIELDS, reason: 'ক'.repeat(1001) })).toEqual({
      ok: false,
      errors: ['reason_too_long'],
    });
    expect(staffRequest('disable', { ...FIELDS, reason: 'ক'.repeat(1000) }).ok).toBe(true);
    // A form POST writes a line end as CRLF, the script reads LF: the 2 checks count the same.
    const lines = `${'A'.repeat(499)}\n${'B'.repeat(500)}`;
    for (const reason of [lines, lines.replaceAll('\n', '\r\n')]) {
      expect(staffRequest('disable', { ...FIELDS, reason })).toEqual({
        ok: true,
        body: { reason: lines },
      });
    }
    expect(staffRequest('role', { ...FIELDS, role: 'prb_admin' })).toEqual({
      ok: true,
      body: { role: 'prb_admin', reason: REASON },
    });
    for (const role of ['', 'boss', 'toString']) {
      expect(staffRequest('role', { ...FIELDS, role, reason: '' }), role).toEqual({
        ok: false,
        errors: ['role_invalid', 'reason_required'],
      });
    }
  });
});

describe('the list of the staff accounts', () => {
  it('TC-R1-106-08 (rows) each value of a row is a word', () => {
    const rows = staffRows([...ALL, { ...PU1, status: 'active' }], NOW);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toEqual({
      id: SA1.id,
      href: `/staff/${SA1.id}`,
      name: 'RINA DAS',
      nameLang: undefined,
      email: 'sa1@prb.example.test',
      role: 'Super admin',
      state: 'Active',
      secondFactor: 'On',
      firstPassword: 'Changed',
    });
    expect(rows[1]?.nameLang).toBe('bn');
    expect(rows[2]).toMatchObject({
      role: 'PRB admin',
      secondFactor: 'Off',
      firstPassword: 'First password not changed yet. It ends at 11 Dec 2026, 12:30:00 IST.',
    });
    expect(rows[3]).toMatchObject({ role: 'PRB user', state: 'Disabled' });
    expect(rows[4]?.firstPassword).toBe(
      'The first password ended at 8 Dec 2026, 12:29:59 IST. It was not changed.',
    );
    expect(rows[5]?.state).toBe('Active');
    expect(firstPasswordState({ firstPasswordExpiresAt: at(NOW) }, NOW)).toBe('ended');
    expect(firstPasswordState({ firstPasswordExpiresAt: at(NOW + 1) }, NOW)).toBe('pending');
  });

  it('TC-R1-106-09 (query) the filter keeps the order of the full list', () => {
    expect(filterStaff(ALL, { role: null, state: null })).toEqual(ALL);
    expect(filterStaff(ALL, { role: 'prb_user', state: null })).toEqual([PU1]);
    expect(filterStaff(ALL, { role: null, state: 'disabled' })).toEqual([PU1]);
    expect(filterStaff(ALL, { role: 'prb_user', state: 'disabled' })).toEqual([PU1]);
    expect(filterStaff(ALL, { role: 'vle_operator', state: null })).toEqual([]);
    expect(filterStaff(ALL, { role: 'prb_admin', state: null })).toEqual([PA2, ENDED]);
  });

  it('TC-R1-106-10 a bad filter value is an error, and its text does not repeat the value', () => {
    for (const bad of [
      { role: 'boss' },
      { role: 'toString' },
      { state: 'deleted' },
      { role: ['prb_user', 'prb_admin'] },
      { x: '1' },
    ]) {
      expect(staffListQuery(bad), JSON.stringify(bad)).toEqual({ error: true });
    }
    expect(staffListQuery({})).toEqual({ role: null, state: null });
    expect(staffListQuery({ role: '', state: '' })).toEqual({ role: null, state: null });
    expect(staffListQuery({ role: 'prb_user', state: 'disabled' })).toEqual({
      role: 'prb_user',
      state: 'disabled',
    });
    for (const value of ['boss', 'toString', 'deleted']) {
      expect(STAFF_TEXT.badQuery, value).not.toContain(value);
    }
  });

  it('TC-R1-106-11 the search finds a plain part of the name or of the e-mail', () => {
    const rows = [SA1, SA3, PU1];
    const decomposed = '\u09B8\u09C7\u09D7\u09B0\u09AD';
    expect(decomposed.normalize('NFC')).toBe('সৌরভ'.normalize('NFC'));
    expect(searchStaff(rows, 'rina')).toEqual([SA1]);
    expect(searchStaff(rows, 'SA1@PRB')).toEqual([SA1]);
    expect(searchStaff(rows, '  das  ')).toEqual([SA1]);
    expect(searchStaff(rows, 'সৌরভ')).toEqual([SA3]);
    expect(searchStaff(rows, decomposed)).toEqual([SA3]);
    expect(searchStaff(rows, '.*')).toEqual([]);
    expect(searchStaff(rows, 'zzz')).toEqual([]);
    expect(searchStaff(rows, '')).toEqual(rows);
  });

  it('TC-R1-106-12 (count) only a super admin that can sign in counts', () => {
    const cases: [string, StaffAccountView[], number][] = [
      ['a', [SA1], 1],
      ['b', [SA1, SA2], 2],
      ['c', [SA1, { ...SA2, status: 'disabled' }], 1],
      ['d', [SA1, { ...SA2, firstPasswordExpiresAt: at(NOW - 1) }], 1],
      ['e', [SA1, { ...SA2, firstPasswordExpiresAt: at(NOW) }], 1],
      ['f', [SA1, { ...SA2, firstPasswordExpiresAt: at(NOW + 1) }], 2],
      ['g', [SA1, { ...SA2, totpEnabled: false }], 2],
      ['other roles', [SA1, PA2, PU1], 1],
      ['none', [], 0],
    ];
    for (const [label, accounts, count] of cases) {
      expect(usableSuperAdmins(accounts, NOW), label).toBe(count);
      expect(listWarning(accounts, NOW), label).toBe(
        count < 2 ? STAFF_TEXT.fewSuperAdmins(count) : null,
      );
    }
  });
});

describe('the actions that the page of 1 account offers', () => {
  const context = { meId: SA1.id, otherUsableSuperAdmins: 1, nowMs: NOW };
  const activeUser = detail(PU1, { status: 'active' });

  it('TC-R1-106-13 (actions) an active PRB user with a login lock', () => {
    const target = detail(activeUser, { loginLock: { lockedSeconds: 600, failures: 5 } });
    expect(staffActions(target, context)).toEqual({
      disable: { offered: true },
      enable: { offered: false, why: null },
      role: { offered: true },
      'totp-reset': { offered: true },
      'login-unlock': { offered: true },
      grant: { offered: true },
    });
  });

  it('TC-R1-106-14 the own account has no action, with the ID in lower or upper case', () => {
    const own = { offered: false, why: 'own_account' };
    for (const meId of [SA1.id, SA1.id.toUpperCase()]) {
      expect(staffActions(detail(SA1), { ...context, meId }), meId).toEqual({
        disable: own,
        enable: { offered: false, why: null },
        role: own,
        'totp-reset': own,
        'login-unlock': own,
        grant: own,
      });
    }
  });

  it('TC-R1-106-15 the last usable super admin keeps its state and its role', () => {
    const last = { offered: false, why: 'last_super_admin' };
    const alone = staffActions(detail(SA2), { ...context, otherUsableSuperAdmins: 0 });
    expect(alone.disable).toEqual(last);
    expect(alone.role).toEqual(last);
    const two = staffActions(detail(SA2), context);
    expect(two.disable).toEqual({ offered: true });
    expect(two.role).toEqual({ offered: true });
    const ended = staffActions(detail(SA2, { firstPasswordExpiresAt: at(NOW - 1) }), context);
    expect(ended.disable).toEqual({ offered: true });
    expect(ended.role).toEqual({ offered: true });
  });

  it('TC-R1-106-16 a role change needs an account with no permission', () => {
    expect(staffActions({ ...activeUser, permissions: [GRANT] }, context).role).toEqual({
      offered: false,
      why: 'grants_exist',
    });
    expect(staffActions(activeUser, context).role).toEqual({ offered: true });
    expect(otherRoles('prb_user')).toEqual(['super_admin', 'prb_admin', 'vle_operator']);
  });

  it('TC-R1-106-17 an action with nothing to change is not offered', () => {
    const of = (values: Partial<StaffDetailAnswer>): ReturnType<typeof staffActions> =>
      staffActions({ ...activeUser, ...values }, context);
    // (a), (b)
    expect(of({ totpEnabled: false })['totp-reset']).toEqual({
      offered: false,
      why: 'no_second_factor',
    });
    expect(of({ loginLock: { lockedSeconds: 0, failures: 0 } })['login-unlock']).toEqual({
      offered: false,
      why: 'no_login_lock',
    });
    // (c), (d)
    for (const loginLock of [
      { lockedSeconds: 0, failures: 1 },
      { lockedSeconds: 1, failures: 0 },
    ]) {
      expect(of({ loginLock })['login-unlock']).toEqual({ offered: true });
    }
    // (e), (f)
    const disabled = of({ status: 'disabled' });
    expect(disabled.enable).toEqual({ offered: true });
    expect(disabled.disable).toEqual({ offered: false, why: null });
    expect(of({ role: 'prb_admin' }).grant).toEqual({
      offered: false,
      why: 'role_takes_no_grants',
    });
  });
});

describe('the outcome of an answer of the admin group', () => {
  const form = (error: string): unknown => ({ kind: 'form-error', error });
  const refused = (refusal: string): unknown => ({ kind: 'refused', refusal });

  it('TC-R1-106-23 (outcome) only the success status of the action gives its notice', () => {
    const success: Record<StaffAction, [number, string]> = {
      disable: [200, 'disabled'],
      enable: [200, 'enabled'],
      role: [200, 'role-changed'],
      'totp-reset': [204, 'second-factor-reset'],
      'login-unlock': [204, 'login-unlocked'],
      grant: [201, 'permission-given'],
      revoke: [204, 'permission-removed'],
    };
    for (const action of STAFF_ACTIONS) {
      const [good, notice] = success[action];
      for (const status of [200, 201, 202, 204]) {
        expect(staffOutcome(action, { status, body: null }), `${action} ${String(status)}`).toEqual(
          status === good ? { kind: 'notice', notice } : { kind: 'failed' },
        );
      }
    }
  });

  it('TC-R1-106-24 (map) each refusal of the admin group has its own plain text', () => {
    const cases: [StaffAction, number, string, unknown][] = [
      ['disable', 409, 'self_change_refused', refused('own-account')],
      ['disable', 409, 'no_change', refused('already-disabled')],
      ['disable', 409, 'last_super_admin', refused('last-super-admin')],
      ['role', 409, 'grants_exist', refused('grants-exist')],
      ['grant', 409, 'grant_exists', refused('grant-exists')],
      ['enable', 409, 'staff_email_taken', refused('email-taken')],
      ['revoke', 404, 'grant_not_found', refused('permission-gone')],
      ['disable', 422, 'reason_required', form('reason_required')],
      ['role', 422, 'invalid_role', form('role_invalid')],
      ['grant', 422, 'unknown_permission', form('permission_unknown')],
      ['grant', 422, 'role_takes_no_grants', refused('role-takes-no-grants')],
      ['grant', 422, 'permission_not_allowed', form('permission_not_allowed')],
      ['grant', 422, 'scope_not_allowed', form('scope_invalid')],
      ['grant', 422, 'unknown_drive', form('drive_unknown')],
    ];
    const texts = cases.map(([action, status, error, expected]) => {
      const outcome = staffOutcome(action, { status, body: { error } });
      expect(outcome, error).toEqual(expected);
      const text =
        outcome.kind === 'refused'
          ? STAFF_TEXT.refusals[outcome.refusal]
          : outcome.kind === 'form-error'
            ? STAFF_TEXT.formErrors[outcome.error]
            : '';
      expect(text, error).not.toBe('');
      expect(text.includes(error), error).toBe(false);
      return text;
    });
    expect(new Set(texts).size).toBe(14);

    const unchanged: [StaffAction, string][] = [
      ['disable', 'already-disabled'],
      ['enable', 'already-enabled'],
      ['role', 'same-role'],
      ['totp-reset', 'no-second-factor'],
      ['login-unlock', 'no-login-lock'],
    ];
    for (const [action, key] of unchanged) {
      expect(staffOutcome(action, { status: 409, body: { error: 'no_change' } }), action).toEqual(
        refused(key),
      );
    }
    // The 2 actions with no such answer.
    for (const action of ['grant', 'revoke'] as const) {
      expect(staffOutcome(action, { status: 409, body: { error: 'no_change' } }), action).toEqual({
        kind: 'failed',
      });
    }
  });

  it('TC-R1-106-24 (map) the query of a page gives only the keys of the closed lists', () => {
    for (const key of STAFF_NOTICES) expect(readStaffNotice({ notice: key })).toBe(key);
    for (const key of STAFF_REFUSALS) expect(readStaffRefusal({ refusal: key })).toBe(key);
    for (const key of STAFF_FORM_ERRORS) expect(readStaffFormErrors({ error: key })).toEqual([key]);
    for (const bad of [undefined, '', 'x', 'toString', ['disabled', 'disabled']]) {
      expect(readStaffNotice({ notice: bad }), String(bad)).toBeUndefined();
    }
    for (const bad of [undefined, '', 'x', 'toString', ['own-account', 'same-role']]) {
      expect(readStaffRefusal({ refusal: bad }), String(bad)).toBeUndefined();
    }
    const four = ['drive_required', 'board_invalid', 'venue_invalid', 'reason_required'];
    expect(readStaffFormErrors({ error: four })).toEqual(four);
    for (const bad of [
      undefined,
      '',
      'x',
      'toString',
      ['drive_required', 'x'],
      ['drive_required', 'drive_required'],
      [...four, 'scope_invalid'],
    ]) {
      expect(readStaffFormErrors({ error: bad }), String(bad)).toEqual([]);
    }
  });

  it('TC-R1-106-25 (map) each other answer has no detail of the server', () => {
    const cases: [StaffAction, number, unknown, string][] = [
      ['disable', 401, { error: 'unauthorized' }, 'session-ended'],
      ['disable', 403, { error: 'forbidden' }, 'no-access'],
      ['disable', 404, { error: 'staff_not_found' }, 'not-found'],
      ['revoke', 404, { error: 'staff_not_found' }, 'not-found'],
      ['disable', 409, { error: 'x' }, 'failed'],
      ['disable', 409, { error: 'toString' }, 'failed'],
      ['disable', 409, null, 'failed'],
      ['disable', 422, { error: 'last_super_admin' }, 'failed'],
      ['disable', 500, { error: 'x', stack: 'at db' }, 'failed'],
      ['disable', 503, null, 'failed'],
    ];
    for (const [action, status, body, kind] of cases) {
      expect(staffOutcome(action, { status, body }), `${String(status)} ${kind}`).toEqual({ kind });
    }
    expect(staffOutcome('disable', { network: true })).toEqual({ kind: 'failed' });
  });
});
