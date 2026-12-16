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
const ENTRY = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

type Call = [URL | string, RequestInit];

function logLines(stdout: MockInstance<typeof process.stdout.write>): Record<string, unknown>[] {
  return stdout.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

describe('calls of the console server for the duplicate queue', () => {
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

  it('TC-R1-26-40 (client) the calls send only the cookie, the forwarded values and the given body', async () => {
    const answer = { items: [], nextCursor: null, total: 0, drives: ['kpsi26'] };
    const fetchMock = vi.fn(() => Promise.resolve(Response.json(answer, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();

    const list = await api.getDuplicates(TOKEN, FORWARD, {
      status: 'open',
      drive: 'kpsi26',
      olderThanDays: '7',
    });
    expect(list).toEqual({ status: 'ok', value: answer });
    const [url, init] = fetchMock.mock.calls[0] as unknown as Call;
    expect(String(url)).toBe(
      `${ADMIN_API_URL}/admin/v1/duplicates?status=open&drive=kpsi26&olderThanDays=7`,
    );
    const headers = new Headers(init.headers);
    expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
    expect(init.cache).toBe('no-store');
    expect(init.method ?? 'GET').toBe('GET');

    await api.getDuplicate(TOKEN, FORWARD, ENTRY.toUpperCase());
    const [pairUrl] = fetchMock.mock.calls[1] as unknown as Call;
    expect(String(pairUrl)).toBe(`${ADMIN_API_URL}/admin/v1/duplicates/${ENTRY}`);

    const done = await api.actDuplicate(TOKEN, FORWARD, ENTRY.toUpperCase(), 'confirm', {
      decision: 'duplicate',
      reason: 'x',
    });
    expect(done).toEqual({ status: 200, body: answer });
    const [actUrl, actInit] = fetchMock.mock.calls[2] as unknown as Call;
    expect(String(actUrl)).toBe(`${ADMIN_API_URL}/admin/v1/duplicates/${ENTRY}/decision`);
    expect(actInit.method).toBe('POST');
    expect(actInit.body).toBe('{"decision":"duplicate","reason":"x"}');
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

    await api.actDuplicate(TOKEN, FORWARD, ENTRY, 'refuse', {
      decision: 'not_duplicate',
      reason: 'x',
    });
    expect(String((fetchMock.mock.calls[3] as unknown as Call)[0])).toBe(
      `${ADMIN_API_URL}/admin/v1/duplicates/${ENTRY}/decision`,
    );
    await api.actDuplicate(TOKEN, { ...FORWARD, origin: null }, ENTRY, 'unlink', {
      reasonCode: 'other',
      reason: 'x',
    });
    const [unlinkUrl, unlinkInit] = fetchMock.mock.calls[4] as unknown as Call;
    expect(String(unlinkUrl)).toBe(`${ADMIN_API_URL}/admin/v1/duplicates/${ENTRY}/unlink`);
    expect(unlinkInit.body).toBe('{"reasonCode":"other","reason":"x"}');
    expect(new Headers(unlinkInit.headers).has('origin')).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('TC-R1-26-70 (client) an id that is not a UUID makes no call', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(Response.json({}, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    expect(await api.getDuplicate(TOKEN, FORWARD, 'abc')).toEqual({ status: 'not_found' });
    expect(await api.getDuplicate(TOKEN, FORWARD, `${ENTRY}/../x`)).toEqual({
      status: 'not_found',
    });
    const none = { status: 404, body: null };
    expect(await api.actDuplicate(TOKEN, FORWARD, 'abc', 'confirm', {})).toEqual(none);
    expect(
      await api.actDuplicate(
        TOKEN,
        FORWARD,
        ENTRY,
        'merge' as Parameters<typeof api.actDuplicate>[3],
        {},
      ),
    ).toEqual(none);
    expect(
      await api.actDuplicate(
        TOKEN,
        FORWARD,
        ENTRY,
        'toString' as Parameters<typeof api.actDuplicate>[3],
        {},
      ),
    ).toEqual(none);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-26-59 (client) a 400 of the list gives bad_request, a 500 gives unavailable with a log line that has no query', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: 'bad_request' }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: 'internal_error' }, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ error: 'forbidden' }, { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const query = { status: 'open', drive: 'zz99' };
    expect(await api.getDuplicates(TOKEN, FORWARD, query)).toEqual({ status: 'bad_request' });
    expect(stdout).not.toHaveBeenCalled();
    expect(await api.getDuplicates(TOKEN, FORWARD, query)).toEqual({ status: 'unavailable' });
    const lines = logLines(stdout);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: 'admin_api_unavailable',
      requestId: FORWARD.requestId,
      path: '/admin/v1/duplicates',
      status: 500,
    });
    expect(String(stdout.mock.calls[0]?.[0])).not.toContain('drive=');
    expect(String(stdout.mock.calls[0]?.[0])).not.toContain('zz99');
    expect(await api.getDuplicates(TOKEN, FORWARD, query)).toEqual({ status: 'forbidden' });
  });
});
