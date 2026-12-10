import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Forward } from '../lib/request-info.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const TOKEN = 'A'.repeat(43);
const FORWARD: Forward & { origin: string | null } = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
  origin: 'https://console.test',
};

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

type Call = [URL | string, RequestInit];

describe('calls of the console server for the drive configuration', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('TC-R1-29-70 (api) act sends only checked values', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(Response.json({ driveCode: 'kp_cons_2024', version: 2 }, { status: 200 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const result = await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'approve', {
      contentHash: 'a'.repeat(64),
    });
    expect(result).toEqual({ status: 200, body: { driveCode: 'kp_cons_2024', version: 2 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as Call;
    expect(String(url)).toBe(`${ADMIN_API_URL}/admin/v1/drives/kp_cons_2024/versions/2/approve`);
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ contentHash: 'a'.repeat(64) }));
    const headers = new Headers(init.headers);
    expect([...headers.keys()].sort()).toEqual([
      'content-type',
      'cookie',
      'origin',
      'user-agent',
      'x-forwarded-for',
    ]);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('origin')).toBe('https://console.test');
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('TC-R1-29-70 (api) each action has its route, and no Origin is never made up', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json({}, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const routes = {
      prepare: 'prepare',
      approve: 'approve',
      refuse: 'refuse',
      publish: 'publish',
      'recheck-approve': 'recheck/approve',
      'recheck-refuse': 'recheck/refuse',
    } as const;
    for (const [action, route] of Object.entries(routes) as [keyof typeof routes, string][]) {
      await api.act(TOKEN, { ...FORWARD, origin: null }, 'wbp_si_2024', '999999', action, {});
      const [url, init] = fetchMock.mock.calls.at(-1) as unknown as Call;
      expect(String(url)).toBe(
        `${ADMIN_API_URL}/admin/v1/drives/wbp_si_2024/versions/999999/${route}`,
      );
      expect(new Headers(init.headers).has('origin')).toBe(false);
    }
  });

  it('TC-R1-29-70 (api) a bad code, a bad version or an unknown action makes no request', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json({}, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const none = { status: 404, body: null };
    expect(await api.act(TOKEN, FORWARD, '../x', '2', 'approve', {})).toEqual(none);
    expect(await api.act(TOKEN, FORWARD, 'Kp_cons', '2', 'approve', {})).toEqual(none);
    expect(await api.act(TOKEN, FORWARD, 'a'.repeat(54), '2', 'approve', {})).toEqual(none);
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '0', 'approve', {})).toEqual(none);
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '02', 'approve', {})).toEqual(none);
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '1234567', 'approve', {})).toEqual(none);
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2/x', 'approve', {})).toEqual(none);
    expect(
      await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'delete' as unknown as 'approve', {}),
    ).toEqual(none);
    expect(
      await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'constructor' as unknown as 'approve', {}),
    ).toEqual(none);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-29-70 (api) a rejected fetch gives network, an answer that is not JSON gives a null body', async () => {
    const api = await load();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('connect ECONNREFUSED')));
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'approve', {})).toEqual({
      network: true,
    });
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>', { status: 502 })));
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'approve', {})).toEqual({
      status: 502,
      body: null,
    });
    vi.stubGlobal('fetch', () =>
      Promise.resolve(Response.json({ error: 'invalid_state', state: 'refused' }, { status: 409 })),
    );
    expect(await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'approve', {})).toEqual({
      status: 409,
      body: { error: 'invalid_state', state: 'refused' },
    });
  });

  it('TC-R1-29-70 (api) the read functions call the routes and check the values', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json({ ok: 1 }, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const urls = (): string[] =>
      fetchMock.mock.calls.map((c) => String((c as unknown as Call)[0]).replace(ADMIN_API_URL, ''));
    expect(await api.getDrives(TOKEN, FORWARD)).toEqual({ status: 'ok', value: { ok: 1 } });
    await api.getVersions(TOKEN, FORWARD, 'kp_cons_2024');
    await api.getVersion(TOKEN, FORWARD, 'kp_cons_2024', '2');
    await api.getCompare(TOKEN, FORWARD, 'kp_cons_2024', '1', '4');
    await api.getRecheck(TOKEN, FORWARD, 'kp_cons_2024', '2');
    expect(urls()).toEqual([
      '/admin/v1/drives',
      '/admin/v1/drives/kp_cons_2024/versions',
      '/admin/v1/drives/kp_cons_2024/versions/2',
      '/admin/v1/drives/kp_cons_2024/compare?from=1&to=4',
      '/admin/v1/drives/kp_cons_2024/versions/2/recheck',
    ]);
    // A value that fails the check: no request, not_found.
    fetchMock.mockClear();
    expect(await api.getVersions(TOKEN, FORWARD, 'zz/../')).toEqual({ status: 'not_found' });
    expect(await api.getVersion(TOKEN, FORWARD, 'kp_cons_2024', 'abc')).toEqual({
      status: 'not_found',
    });
    expect(await api.getCompare(TOKEN, FORWARD, 'kp_cons_2024', '1', '4&x=1')).toEqual({
      status: 'not_found',
    });
    expect(await api.getRecheck(TOKEN, FORWARD, 'kp_cons_2024', '0')).toEqual({
      status: 'not_found',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
