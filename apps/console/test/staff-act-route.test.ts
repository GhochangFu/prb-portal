// POST /staff/:id/:action/act (R1-106 Task 4): the path, the session cookie, the form token, the
// checks before the call, the body of the call, and the redirect or the plain page of each answer
// of the admin group. actStaff is a spy: no network.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { staffTokenOf } from '../lib/form-token.server.js';
import type { ActAnswer } from '../lib/hold-view.js';
import { STAFF_ACTIONS, STAFF_NOTICES, type StaffAction } from '../lib/staff-view.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  actStaff: vi.fn(),
}));

const { actStaff } = await import('../lib/admin-api.server.js');
const { POST } = await import('../app/staff/[id]/[action]/act/route.js');
const actMock = vi.mocked(actStaff);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const ID = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const ID_2 = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';
const GRANT = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const GRANT_2 = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e60';
const PAGE = `/staff/${ID}`;
const ENDED = `/sign-in/ended?returnTo=${encodeURIComponent(PAGE)}`;
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const REASON = 'Order 12/2026: new duty';
const NO_ACCESS = 'You do not have access to this page';
const CODE = 'verification.work';
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: REQUEST_ID,
  origin: ORIGIN,
};

async function post(
  action: string,
  fields: Record<string, string> | null,
  options: { cookie?: string | null; id?: string } = {},
): Promise<Response> {
  const id = options.id ?? ID;
  const headers = new Headers({
    origin: ORIGIN,
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (fields !== null) headers.set('content-type', 'application/x-www-form-urlencoded');
  const cookie = options.cookie === undefined ? SESSION : options.cookie;
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const request = new NextRequest(`${ORIGIN}/staff/${id}/${action}/act`, {
    method: 'POST',
    headers,
    ...(fields === null ? {} : { body: new URLSearchParams(fields).toString() }),
  });
  const answer = await POST(request, { params: Promise.resolve({ id, action }) });
  expect(answer.headers.get('cache-control')).toBe('no-store');
  return answer;
}

// The fields of a good form of the action.
function form(action: StaffAction, extra: Record<string, string> = {}): Record<string, string> {
  const scope: Partial<Record<StaffAction, Record<string, string>>> = {
    role: { role: 'prb_admin' },
    grant: { code: CODE, drive: 'kpc26', board: 'B1', venue: '' },
    revoke: { grant: GRANT },
  };
  const token = staffTokenOf(SESSION, ID, action, action === 'revoke' ? GRANT : undefined);
  return { token, reason: REASON, ...scope[action], ...extra };
}

describe('POST /staff/:id/:action/act', () => {
  beforeEach(() => {
    actMock.mockReset();
  });

  it('TC-R1-106-21 no session, a token of other values and a bad path make no call', async () => {
    for (const cookie of [null, 'abc']) {
      const answer = await post('disable', form('disable'), { cookie });
      expect(answer.status).toBe(303);
      expect(answer.headers.get('location')).toBe(ENDED);
    }
    const refused: [string, StaffAction, Record<string, string> | null][] = [
      [
        'session',
        'disable',
        form('disable', { token: staffTokenOf(OTHER_SESSION, ID, 'disable') }),
      ],
      ['account', 'disable', form('disable', { token: staffTokenOf(SESSION, ID_2, 'disable') })],
      ['action', 'disable', form('disable', { token: staffTokenOf(SESSION, ID, 'enable') })],
      ['grant', 'revoke', form('revoke', { grant: GRANT_2 })],
      ['no body', 'disable', null],
      ['no body of a revoke', 'revoke', null],
    ];
    for (const [name, action, fields] of refused) {
      const answer = await post(action, fields);
      expect(answer.status, name).toBe(403);
      expect(await answer.text(), name).toContain(NO_ACCESS);
    }
    expect((await post('disable', form('disable'), { id: 'x' })).status).toBe(404);
    for (const action of ['delete', 'toString']) {
      expect((await post(action, form('disable'))).status, action).toBe(404);
    }
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-106-22 the reason must have 1 to 1000 code points; it goes into no location', async () => {
    const long = 'ক'.repeat(1001);
    const bad: [string, string][] = [
      ['', 'reason_required'],
      ['   ', 'reason_required'],
      [long, 'reason_too_long'],
    ];
    for (const [reason, error] of bad) {
      const answer = await post('disable', form('disable', { reason }));
      expect(answer.status).toBe(303);
      expect(answer.headers.get('location')).toBe(`${PAGE}/disable?error=${error}`);
    }
    expect(actMock).not.toHaveBeenCalled();

    for (const reason of ['x', 'ক'.repeat(1000), '\u{1F600}'.repeat(1000)]) {
      actMock.mockReset();
      actMock.mockResolvedValueOnce({ status: 200, body: {} });
      const answer = await post('disable', form('disable', { reason }));
      expect(actMock).toHaveBeenCalledTimes(1);
      expect(actMock.mock.lastCall?.[4].reason === reason).toBe(true);
      expect(answer.headers.get('location')).toBe(`${PAGE}?notice=disabled`);
    }
    const secret = 'REASON-SECRET-77';
    for (const status of [200, 401, 409, 422]) {
      actMock.mockResolvedValueOnce({ status, body: { error: 'reason_required' } });
      const answer = await post('disable', form('disable', { reason: secret }));
      expect((answer.headers.get('location') ?? '').includes(secret)).toBe(false);
      expect((await answer.text()).includes(secret)).toBe(false);
    }
  });

  it('TC-R1-106-23 (route) each action makes 1 call with only its fields, then shows its notice', async () => {
    const reason = REASON;
    const cases: [StaffAction, number, Record<string, string>, string | undefined][] = [
      ['disable', 200, { reason }, undefined],
      ['enable', 200, { reason }, undefined],
      ['role', 200, { role: 'prb_admin', reason }, undefined],
      ['totp-reset', 204, { reason }, undefined],
      ['login-unlock', 204, { reason }, undefined],
      ['grant', 201, { code: CODE, driveCode: 'kpc26', boardCode: 'B1', reason }, undefined],
      ['revoke', 204, { reason }, GRANT],
    ];
    const notices: string[] = [];
    for (const [action, status, body, grantId] of cases) {
      actMock.mockReset();
      actMock.mockResolvedValueOnce({ status, body: null });
      const fields = form(action, action === 'revoke' ? { grant: GRANT.toUpperCase() } : {});
      const answer = await post(action, { ...fields, x: '1' }, { id: ID.toUpperCase() });
      expect(actMock.mock.calls, action).toEqual([[SESSION, FORWARD, ID, action, body, grantId]]);
      expect(answer.status, action).toBe(303);
      const location = answer.headers.get('location') ?? '';
      expect(location.startsWith(`${PAGE}?notice=`), action).toBe(true);
      notices.push(location.slice(`${PAGE}?notice=`.length));
    }
    expect(notices).toEqual([...STAFF_NOTICES]);
  });

  it('TC-R1-106-24 (route) each refusal goes to the page that shows its text, never as a notice', async () => {
    const grantPage = `${PAGE}/grant?code=${CODE}&error=`;
    const cases: [StaffAction, number, string, string][] = [
      ['disable', 409, 'self_change_refused', `${PAGE}?refusal=own-account`],
      ['disable', 409, 'no_change', `${PAGE}?refusal=already-disabled`],
      ['disable', 409, 'last_super_admin', `${PAGE}?refusal=last-super-admin`],
      ['role', 409, 'grants_exist', `${PAGE}?refusal=grants-exist`],
      ['grant', 409, 'grant_exists', `${PAGE}?refusal=grant-exists`],
      ['enable', 409, 'staff_email_taken', `${PAGE}?refusal=email-taken`],
      ['revoke', 404, 'grant_not_found', `${PAGE}?refusal=permission-gone`],
      ['revoke', 422, 'reason_required', `${PAGE}/revoke?grant=${GRANT}&error=reason_required`],
      ['role', 422, 'invalid_role', `${PAGE}/role?error=role_invalid`],
      ['grant', 422, 'unknown_permission', `${grantPage}permission_unknown`],
      ['grant', 422, 'role_takes_no_grants', `${PAGE}?refusal=role-takes-no-grants`],
      ['grant', 422, 'permission_not_allowed', `${grantPage}permission_not_allowed`],
      ['grant', 422, 'scope_not_allowed', `${grantPage}scope_invalid`],
      ['grant', 422, 'unknown_drive', `${grantPage}drive_unknown`],
    ];
    for (const [action, status, error, location] of cases) {
      actMock.mockResolvedValueOnce({ status, body: { error } });
      const answer = await post(action, form(action));
      expect(answer.status, error).toBe(303);
      expect(answer.headers.get('location'), error).toBe(location);
    }
    actMock.mockClear();

    // The errors of the check before the call, in the order of the fields.
    const checked = await post('grant', form('grant', { drive: '', reason: '' }));
    expect(checked.headers.get('location')).toBe(
      `${grantPage}drive_required&error=reason_required`,
    );
    // A code that is not a permission goes into no URL.
    const unknown = await post('grant', form('grant', { code: 'free text' }));
    expect(unknown.headers.get('location')).toBe(`${PAGE}/grant?error=permission_unknown`);
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-106-25 (retry) the failure page of a disable and a reset says how to end the sessions', async () => {
    const again = 'go back and send the form again. This ends the sessions of the account.';
    for (const action of STAFF_ACTIONS) {
      actMock.mockResolvedValueOnce({ status: 500, body: null });
      const body = await (await post(action, form(action))).text();
      expect(body.includes(again), action).toBe(action === 'disable' || action === 'totp-reset');
    }
  });

  it('TC-R1-106-25 the other answers give a plain page with no detail', async () => {
    const notFound = 'Staff account not found';
    const look = 'Look at the account before you try again.';
    const cases: [StaffAction, ActAnswer, number, string][] = [
      ['disable', { status: 401, body: null }, 303, ENDED],
      ['disable', { status: 403, body: { error: 'forbidden' } }, 403, NO_ACCESS],
      ['disable', { status: 404, body: { error: 'staff_not_found' } }, 404, notFound],
      ['disable', { status: 409, body: { error: 'zz_zz' } }, 500, look],
      ['disable', { status: 500, body: { error: 'zz_zz', stack: 'at db' } }, 500, look],
      ['disable', { status: 502, body: null }, 503, look],
      ['disable', { status: 503, body: null }, 503, look],
      ['disable', { status: 504, body: null }, 503, look],
      ['disable', { network: true }, 503, look],
    ];
    for (const [action, result, status, expected] of cases) {
      actMock.mockResolvedValueOnce(result);
      const answer = await post(action, form(action));
      const label = JSON.stringify(result);
      expect(answer.status, label).toBe(status);
      const body = await answer.text();
      if (status === 303) expect(answer.headers.get('location'), label).toBe(expected);
      else expect(body, label).toContain(expected);
      if (status >= 500) {
        expect(body, label).toContain('The change may not be saved');
        expect(body, label).toContain(`Request ID: ${REQUEST_ID}`);
      }
      for (const text of ['zz_zz', 'stack', 'at db', '_not_found', REASON]) {
        expect(body.includes(text), `${label} has ${text}`).toBe(false);
      }
    }
  });
});
