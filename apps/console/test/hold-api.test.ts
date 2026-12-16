// The calls of the console server for the held applications (R1-68 Task 12): the paths, the
// headers and the body of each call. fetch is a stub: no network.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Forward } from '../lib/request-info.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const TOKEN = 'A'.repeat(43);
const FORWARD: Forward & { origin: string | null } = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
  origin: 'https://console.test',
};
const HOLD = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const DRIVE = 't_nofee_2024';
const HOLDS = `${ADMIN_API_URL}/admin/v1/drives/${DRIVE}/holds`;
const RD = 'Same person: the first application stays valid';

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

type Call = [URL | string, RequestInit];

describe('calls of the console server for the held applications', () => {
  let stdout: MockInstance<typeof process.stdout.write>;

  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('TC-R1-68-77 (api) the 3 calls send the session cookie, the forward headers and only the fields of the action', async () => {
    const answer = { items: [], nextCursor: null, total: 0 };
    const fetchMock = vi.fn(() => Promise.resolve(Response.json(answer, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();

    expect(await api.getHolds(TOKEN, FORWARD, DRIVE, null)).toEqual({
      status: 'ok',
      value: answer,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as Call;
    expect(String(url)).toBe(HOLDS);
    const headers = new Headers(init.headers);
    expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
    expect(headers.get('user-agent')).toBe('prb-test/1.0');
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(init.cache).toBe('no-store');
    expect(init.method ?? 'GET').toBe('GET');

    const cursor = `${'a'.repeat(20)}.0123456789abcdef`;
    await api.getHolds(TOKEN, FORWARD, DRIVE, cursor);
    expect(String((fetchMock.mock.calls[1] as unknown as Call)[0])).toBe(
      `${HOLDS}?cursor=${cursor}`,
    );

    await api.getHold(TOKEN, FORWARD, DRIVE, HOLD.toUpperCase());
    expect(String((fetchMock.mock.calls[2] as unknown as Call)[0])).toBe(`${HOLDS}/${HOLD}`);

    const done = await api.actHold(TOKEN, FORWARD, DRIVE, HOLD.toUpperCase(), {
      decision: 'cancel',
      reason: RD,
    });
    expect(done).toEqual({ status: 200, body: answer });
    const [actUrl, actInit] = fetchMock.mock.calls[3] as unknown as Call;
    expect(String(actUrl)).toBe(`${HOLDS}/${HOLD}/decision`);
    expect(actInit.method).toBe('POST');
    expect(JSON.parse(String(actInit.body))).toStrictEqual({ decision: 'cancel', reason: RD });
    const actHeaders = new Headers(actInit.headers);
    expect([...actHeaders.keys()].sort()).toEqual([
      'content-type',
      'cookie',
      'origin',
      'user-agent',
      'x-forwarded-for',
    ]);
    expect(actHeaders.get('origin')).toBe('https://console.test');
    expect(actInit.cache).toBe('no-store');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('TC-R1-68-77 (api) a bad drive or a bad hold ID makes no call; a 400 of the list is bad_request', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'bad_request' }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: 'drive_not_found' }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ error: 'internal_error' }, { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    expect(await api.getHolds(TOKEN, FORWARD, 'T_NOFEE', null)).toEqual({ status: 'not_found' });
    expect(await api.getHold(TOKEN, FORWARD, DRIVE, 'abc')).toEqual({ status: 'not_found' });
    expect(await api.getHold(TOKEN, FORWARD, '../x', HOLD)).toEqual({ status: 'not_found' });
    const none = { status: 404, body: null };
    expect(
      await api.actHold(TOKEN, FORWARD, DRIVE, 'abc', { decision: 'release', reason: RD }),
    ).toEqual(none);
    expect(
      await api.actHold(TOKEN, FORWARD, 'zz-99', HOLD, { decision: 'release', reason: RD }),
    ).toEqual(none);
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await api.getHolds(TOKEN, FORWARD, DRIVE, null)).toEqual({ status: 'bad_request' });
    expect(await api.getHolds(TOKEN, FORWARD, DRIVE, null)).toEqual({ status: 'not_found' });
    expect(await api.getHolds(TOKEN, FORWARD, DRIVE, null)).toEqual({ status: 'unavailable' });
    // The log line has the path only.
    const line = String(stdout.mock.calls.at(-1)?.[0]);
    expect(line).toContain('admin_api_unavailable');
    expect(line).not.toContain('cursor');
  });
});
