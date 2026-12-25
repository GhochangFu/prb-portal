import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Forward } from '../lib/request-info.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const CODE = 'kp_cons_2024';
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
  it('TC-R1-56-15 (api) act with the action withdraw', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        Response.json(
          { driveCode: 'kp_cons_2024', version: 2, state: 'withdrawn' },
          { status: 200 },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const result = await api.act(TOKEN, FORWARD, 'kp_cons_2024', '2', 'withdraw', { reason: 'x' });
    expect(result).toEqual({
      status: 200,
      body: { driveCode: 'kp_cons_2024', version: 2, state: 'withdrawn' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as Call;
    expect(String(url)).toBe(`${ADMIN_API_URL}/admin/v1/drives/kp_cons_2024/versions/2/withdraw`);
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"reason":"x"}');
  });

  it('TC-R1-108-86 (api) openVersionFile takes only the file that it asked for', async () => {
    const JSON_TYPE = 'application/json; charset=utf-8';
    const BODY = '{\n  "nameBn": "কলকাতা পুলিশ"\n}\n';
    const writes = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const api = await load();
    const answerWith = (answer: Response | Error) => {
      const mock = vi.fn(() =>
        answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
      );
      vi.stubGlobal('fetch', mock);
      return mock;
    };
    const fileAnswer = (fileName: string, type = JSON_TYPE): Response =>
      new Response(BODY, {
        status: 200,
        headers: {
          'content-type': type,
          'content-disposition': `attachment; filename="${fileName}"`,
        },
      });
    const open = (name: 'config' | 'candidates' | 'open-points', code = CODE, version = '2') =>
      api.openVersionFile(TOKEN, FORWARD, code, version, name, new AbortController().signal);

    for (const [name, fileName] of [
      ['config', 'v2.json'],
      ['candidates', 'v2.candidates.json'],
      ['open-points', 'open-points.json'],
    ] as const) {
      const mock = answerWith(fileAnswer(fileName));
      const opened = await open(name);
      expect(opened.status, name).toBe('ok');
      if (opened.status !== 'ok') return;
      expect(opened.contentType).toBe(JSON_TYPE);
      expect(opened.contentDisposition).toBe(`attachment; filename="${fileName}"`);
      expect(await new Response(opened.body).text()).toBe(BODY);
      expect(mock).toHaveBeenCalledTimes(1);
      const [url, init] = mock.mock.calls[0] as unknown as Call;
      expect(String(url)).toBe(
        `${ADMIN_API_URL}/admin/v1/drives/kp_cons_2024/versions/2/files/${name}`,
      );
      expect([...new Headers(init.headers).keys()].sort()).toEqual([
        'cookie',
        'user-agent',
        'x-forwarded-for',
      ]);
      expect(init.cache).toBe('no-store');
      expect(init.method ?? 'GET').toBe('GET');
    }

    // A 200 with another file, another name form, another type or no name is not the file.
    for (const answer of [
      fileAnswer('v3.json'),
      fileAnswer('v2.candidates.json'),
      fileAnswer('../v2.json'),
      fileAnswer('v2.json', 'text/html; charset=utf-8'),
      new Response(BODY, { status: 200, headers: { 'content-type': JSON_TYPE } }),
    ]) {
      answerWith(answer);
      expect(await open('config')).toEqual({ status: 'unavailable' });
    }

    const cases: [Response | Error, string][] = [
      [Response.json({ error: 'unauthorized' }, { status: 401 }), 'unauthorized'],
      [Response.json({ error: 'forbidden' }, { status: 403 }), 'forbidden'],
      [Response.json({ error: 'file_not_found' }, { status: 404 }), 'not_found'],
      [Response.json({ detail: 'select * from t' }, { status: 500 }), 'unavailable'],
      [new TypeError('connect ECONNREFUSED 127.0.0.1:3101'), 'unavailable'],
    ];
    for (const [answer, status] of cases) {
      answerWith(answer);
      expect(await open('config'), status).toEqual({ status });
    }

    // A bad code or version makes no request.
    const none = answerWith(fileAnswer('v2.json'));
    expect(await open('config', 'kp_cons_2024/../x')).toEqual({ status: 'not_found' });
    expect(await open('config', CODE, '02')).toEqual({ status: 'not_found' });
    expect(none).not.toHaveBeenCalled();

    const logged = writes.mock.calls.map((call) => String(call[0])).join('');
    expect(logged).toContain('admin_api_unavailable');
    for (const secret of ['nameBn', 'কলকাতা', TOKEN, '203.0.113.7', 'select', 'ECONNREFUSED']) {
      expect(logged).not.toContain(secret);
    }
  });

  it('TC-R1-55-16 (api) openRecheckExport', async () => {
    const CSV_TYPE = 'text/csv; charset=utf-8';
    const DISPOSITION = 'attachment; filename="recheck-kp_cons_2024-v2-fee-changes.csv"';
    const BODY = 'application_id,status\r\nA-0001,submitted\r\n';
    const writes = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(BODY, {
          status: 200,
          headers: { 'content-type': CSV_TYPE, 'content-disposition': DISPOSITION },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();
    const opened = await api.openRecheckExport(
      TOKEN,
      FORWARD,
      'kp_cons_2024',
      '2',
      'fee_changes',
      new AbortController().signal,
    );
    expect(opened.status).toBe('ok');
    if (opened.status !== 'ok') return;
    expect(opened.contentType).toBe(CSV_TYPE);
    expect(opened.contentDisposition).toBe(DISPOSITION);
    expect(await new Response(opened.body).text()).toBe(BODY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as Call;
    expect(String(url)).toBe(
      `${ADMIN_API_URL}/admin/v1/drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes`,
    );
    const headers = new Headers(init.headers);
    expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
    expect(headers.get('user-agent')).toBe('prb-test/1.0');
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(init.cache).toBe('no-store');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.signal).toBeInstanceOf(AbortSignal);

    // The not-eligible list has its own query value.
    await api.openRecheckExport(
      TOKEN,
      FORWARD,
      'kp_cons_2024',
      '2',
      'not_eligible',
      new AbortController().signal,
    );
    const [second] = fetchMock.mock.calls[1] as unknown as Call;
    expect(String(second)).toBe(
      `${ADMIN_API_URL}/admin/v1/drives/kp_cons_2024/versions/2/recheck/export?list=not_eligible`,
    );

    // A 200 with another file name, another type or no disposition is not a file of the API.
    for (const answerHeaders of [
      { 'content-type': CSV_TYPE, 'content-disposition': 'attachment; filename="x.csv"' },
      {
        'content-type': CSV_TYPE,
        'content-disposition': 'attachment; filename="recheck-kp_cons_2024-v2-other.csv"',
      },
      { 'content-type': 'text/html; charset=utf-8', 'content-disposition': DISPOSITION },
      { 'content-type': CSV_TYPE },
    ]) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(BODY, { status: 200, headers: answerHeaders }))),
      );
      const result = await api.openRecheckExport(
        TOKEN,
        FORWARD,
        'kp_cons_2024',
        '2',
        'fee_changes',
        new AbortController().signal,
      );
      expect(result, JSON.stringify(answerHeaders)).toEqual({ status: 'unavailable' });
    }

    const cases: [Response | Error, string][] = [
      [Response.json({ error: 'bad_request', requestId: 'r' }, { status: 400 }), 'bad_request'],
      [Response.json({ error: 'unauthorized', requestId: 'r' }, { status: 401 }), 'unauthorized'],
      [Response.json({ error: 'forbidden', requestId: 'r' }, { status: 403 }), 'forbidden'],
      [Response.json({ error: 'recheck_not_found', requestId: 'r' }, { status: 404 }), 'not_found'],
      [
        Response.json({ error: 'too_many_requests', requestId: 'r' }, { status: 429 }),
        'unavailable',
      ],
      [
        Response.json({ error: 'internal_error', detail: 'select * from t' }, { status: 500 }),
        'unavailable',
      ],
      [new TypeError('connect ECONNREFUSED 127.0.0.1:3101'), 'unavailable'],
    ];
    for (const [answer, status] of cases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer))),
      );
      const result = await api.openRecheckExport(
        TOKEN,
        FORWARD,
        'kp_cons_2024',
        '2',
        'fee_changes',
        new AbortController().signal,
      );
      expect(result, status).toEqual({ status });
    }

    // A bad code or version makes no request.
    const none = vi.fn(() => Promise.resolve(new Response('x', { status: 200 })));
    vi.stubGlobal('fetch', none);
    for (const [code, version] of [
      ["ZZ'--", '2'],
      ['kp_cons_2024/../x', '2'],
      ['kp_cons_2024', '02'],
    ] as [string, string][]) {
      expect(
        await api.openRecheckExport(
          TOKEN,
          FORWARD,
          code,
          version,
          'fee_changes',
          new AbortController().signal,
        ),
      ).toEqual({ status: 'not_found' });
    }
    expect(none).not.toHaveBeenCalled();

    // The log has the path only: no body text, no query and no header value.
    const logged = writes.mock.calls.map((call) => String(call[0])).join('');
    expect(logged).toContain('admin_api_unavailable');
    for (const secret of [
      'A-0001',
      'application_id',
      'list=',
      'fee_changes',
      TOKEN,
      'prb-test/1.0',
      '203.0.113.7',
      'recheck-kp_cons_2024',
      'select',
      'ECONNREFUSED',
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});
