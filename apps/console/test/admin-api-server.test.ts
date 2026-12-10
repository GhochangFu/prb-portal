import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Forward } from '../lib/request-info.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const TOKEN = 'A'.repeat(43);
const FORWARD: Forward = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
};

// The module with a new cache of the settings.
async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

type StdoutSpy = MockInstance<typeof process.stdout.write>;

// The log lines that the module wrote to standard output in the test.
function logLines(spy: StdoutSpy): Record<string, unknown>[] {
  return spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
}

describe('calls of the console server to the admin group', () => {
  let stdout: StdoutSpy;

  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('TC-R1-24-04 (server) a call to the admin group sends only the session cookie', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json({ drives: [] }, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    expect(await api.getDashboardDrives(TOKEN, FORWARD)).toEqual({
      status: 'ok',
      value: { drives: [] },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL | string, RequestInit];
    expect(String(url)).toBe(`${ADMIN_API_URL}/admin/v1/dashboard/drives`);
    const headers = new Headers(init.headers);
    expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
    expect(headers.get('user-agent')).toBe('prb-test/1.0');
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.body).toBeUndefined();

    // No client address: no X-Forwarded-For.
    await api.getMe(TOKEN, { ...FORWARD, ip: undefined });
    const second = fetchMock.mock.calls[1] as unknown as [URL | string, RequestInit];
    expect(String(second[0])).toBe(`${ADMIN_API_URL}/admin/v1/me`);
    expect(new Headers(second[1].headers).has('x-forwarded-for')).toBe(false);

    // The drive code is 1 path segment.
    await api.getDriveStatistics(TOKEN, 'kp si/../26', FORWARD);
    const third = fetchMock.mock.calls[2] as unknown as [URL | string, RequestInit];
    expect(String(third[0])).toBe(
      `${ADMIN_API_URL}/admin/v1/dashboard/drives/kp%20si%2F..%2F26/statistics`,
    );
  });

  it('TC-R1-24-04 (server) the statuses 401, 403 and 404 have their own result', async () => {
    const api = await load();
    for (const [status, result] of [
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'not_found'],
    ] as const) {
      vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ error: 'x' }, { status })));
      expect(await api.getMe(TOKEN, FORWARD)).toEqual({ status: result });
    }
    expect(stdout).not.toHaveBeenCalled();
  });

  it('TC-R1-24-31 (server) a 500, a timeout and a refused connection give unavailable and 1 log line with no detail', async () => {
    const failures: [string, () => Promise<Response>][] = [
      ['500', () => Promise.resolve(Response.json({ error: 'internal' }, { status: 500 }))],
      [
        'timeout',
        () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
      ],
      [
        'refused',
        () =>
          Promise.reject(
            new TypeError('fetch failed', {
              cause: new Error('connect ECONNREFUSED api-internal.test:3101'),
            }),
          ),
      ],
    ];
    for (const [name, failure] of failures) {
      stdout.mockClear();
      vi.stubGlobal('fetch', failure);
      const api = await load();
      expect(await api.getDashboardDrives(TOKEN, FORWARD), name).toEqual({
        status: 'unavailable',
      });
      const lines = logLines(stdout);
      expect(lines, name).toHaveLength(1);
      expect(lines[0], name).toMatchObject({
        event: 'admin_api_unavailable',
        requestId: FORWARD.requestId,
        path: '/admin/v1/dashboard/drives',
      });
      const text = JSON.stringify(lines[0]);
      for (const detail of [
        'api-internal.test',
        TOKEN,
        'ECONNREFUSED',
        'timed out',
        'fetch failed',
      ]) {
        expect(text.includes(detail), `${name}: ${detail}`).toBe(false);
      }
    }
  });

  it('TC-R1-24-31 (server) a bad ADMIN_API_URL gives unavailable and 1 log line with no value', async () => {
    vi.stubEnv('ADMIN_API_URL', 'ftp://api-internal.test:3101');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    expect(await api.getMe(TOKEN, FORWARD)).toEqual({ status: 'unavailable' });
    expect(fetchMock).not.toHaveBeenCalled();
    const lines = logLines(stdout);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ event: 'admin_api_unavailable', errorName: 'ConfigError' });
    expect(JSON.stringify(lines[0])).not.toContain('api-internal.test');
  });

  it('TC-R1-24-71 (server) a body that is not JSON throws', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response('db password=x', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const api = await load();
    await expect(api.getDashboardDrives(TOKEN, FORWARD)).rejects.toThrow();
  });
});
