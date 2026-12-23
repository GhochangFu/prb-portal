// The calls of the console server for the staff accounts (R1-106 Task 2): the method, the path, the
// headers and the body of each call. fetch is a stub: no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Forward } from '../lib/request-info.js';
import type { StaffAction } from '../lib/staff-view.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const TOKEN = 'A'.repeat(43);
const FORWARD: Forward & { origin: string | null } = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
  origin: 'https://console.test',
};
const ID = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const GRANT = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const STAFF = `${ADMIN_API_URL}/admin/v1/staff`;
const reason = 'Order 12/2026: new duty';
const NONE = { status: 404, body: null };

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

type Sent = [URL | string, RequestInit];

describe('calls of the console server for the staff accounts', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('TC-R1-106-23 (calls) each action makes 1 call of the closed map with the ID in lower case', async () => {
    const grantBody = { code: 'verification.work', driveCode: 'kpc26', reason };
    const cases: [StaffAction, number, string, string, Record<string, string>][] = [
      ['disable', 200, 'POST', '/disable', { reason }],
      ['enable', 200, 'POST', '/enable', { reason }],
      ['role', 200, 'PUT', '/role', { role: 'prb_admin', reason }],
      ['totp-reset', 204, 'POST', '/totp-reset', { reason }],
      ['login-unlock', 204, 'POST', '/login-unlock', { reason }],
      ['grant', 201, 'POST', '/permissions', grantBody],
      ['revoke', 204, 'DELETE', `/permissions/${GRANT}`, { reason }],
    ];
    const api = await load();
    for (const [action, status, method, end, body] of cases) {
      const fetchMock = vi.fn(() =>
        Promise.resolve(
          status === 204 ? new Response(null, { status }) : Response.json({ id: ID }, { status }),
        ),
      );
      vi.stubGlobal('fetch', fetchMock);
      const answer = await api.actStaff(
        TOKEN,
        FORWARD,
        ID.toUpperCase(),
        action,
        body,
        action === 'revoke' ? GRANT.toUpperCase() : undefined,
      );
      expect(answer, action).toEqual({ status, body: status === 204 ? null : { id: ID } });
      expect(fetchMock, action).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as Sent;
      expect(String(url), action).toBe(`${STAFF}/${ID}${end}`);
      expect(init.method, action).toBe(method);
      expect(init.body, action).toBe(JSON.stringify(body));
      expect(init.cache, action).toBe('no-store');
      const headers = new Headers(init.headers);
      expect(headers.get('origin'), action).toBe('https://console.test');
      expect(headers.get('content-type'), action).toBe('application/json');
      expect(headers.get('cookie'), action).toBe(`__Host-prb_staff=${TOKEN}`);
    }
  });

  it('TC-R1-106-23 (calls) a bad ID, action or grant ID makes no call', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const body = { reason };
    expect(await api.actStaff(TOKEN, FORWARD, 'x', 'disable', body)).toEqual(NONE);
    expect(await api.actStaff(TOKEN, FORWARD, `${ID}/..`, 'disable', body)).toEqual(NONE);
    expect(await api.actStaff(TOKEN, FORWARD, ID, 'toString' as StaffAction, body)).toEqual(NONE);
    expect(await api.actStaff(TOKEN, FORWARD, ID, 'revoke', body)).toEqual(NONE);
    expect(await api.actStaff(TOKEN, FORWARD, ID, 'revoke', body, '../x')).toEqual(NONE);
    expect(await api.getStaffAccount(TOKEN, FORWARD, 'x')).toEqual({ status: 'not_found' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-106-08 (calls) the list and 1 account are 1 read each', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json([], { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    expect(await api.getStaffList(TOKEN, FORWARD)).toEqual({ status: 'ok', value: [] });
    await api.getStaffAccount(TOKEN, FORWARD, ID.toUpperCase());
    const calls = fetchMock.mock.calls as unknown as Sent[];
    expect(calls.map(([url]) => String(url))).toEqual([STAFF, `${STAFF}/${ID}`]);
    expect(calls.every(([, init]) => (init.method ?? 'GET') === 'GET')).toBe(true);
  });
});
