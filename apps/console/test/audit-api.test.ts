// The calls of the console server to the audit routes of the admin group (R1-28 Task 9), in the
// pattern of admin-api-server.test.ts: the URL, the headers, the mapping of each status, and the
// raw JSON texts of the values (each digit stays).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Forward } from '../lib/request-info.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const TOKEN = 'A'.repeat(43);
const FORWARD: Forward = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
};
const CSV_TYPE = 'text/csv; charset=utf-8';
const DISPOSITION = 'attachment; filename="audit-central-20261208T060000Z-20261208T100000Z.csv"';

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

function errorAnswer(status: number, error: string): Response {
  return Response.json({ error, requestId: 'r' }, { status });
}

type Call = [URL | string, RequestInit];

describe('calls of the console server to the audit routes', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('R1-28 support: the audit functions call only the 4 audit routes of ADMIN_API_URL with the forwarded cookie, IP address and device, and send no request ID', async () => {
    const fetchMock = vi.fn((url: URL | string) => {
      const path = new URL(url).pathname;
      if (path === '/admin/v1/audit/events') {
        return Promise.resolve(
          new Response(
            '{"range":{"from":"2026-12-08T06:00:00.000Z","to":"2026-12-08T10:00:00.000Z"},"databases":["central","kpsi26"],"items":[{"id":"7","database":"kpsi26","recordedAt":"2026-12-08T07:00:00.000Z","actorId":null,"actorRole":"system","tableName":"application","operation":"UPDATE","ip":null,"device":null,"reason":null,"orderNo":null,"requestId":null,"dbUser":"prb_app","linked":true,"rowKey":{"id": 9007199254740993}}],"nextCursor":null}',
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      if (path === '/admin/v1/audit/chains') {
        return Promise.resolve(Response.json({ anchorSource: 'run_table', chains: [] }));
      }
      if (path === '/admin/v1/audit/export') {
        return Promise.resolve(
          new Response('id\n', {
            status: 200,
            headers: { 'content-type': CSV_TYPE, 'content-disposition': DISPOSITION },
          }),
        );
      }
      return Promise.resolve(
        new Response('{"id":"102","oldValue":null,"newValue":null}', { status: 200 }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = await load();

    const query = new URLSearchParams(
      'db=kpsi26&source=change&from=2026-12-08T11:30:00.000%2B05:30',
    );
    const list = await api.getAuditEvents(TOKEN, FORWARD, query);
    expect(list.status).toBe('ok');
    if (list.status !== 'ok') return;
    expect(list.value.databases).toEqual(['central', 'kpsi26']);
    expect(list.value.items[0]?.rowKey).toBe('{"id": 9007199254740993}');
    expect(list.value.items[0]?.tableName).toBe('application');
    expect(list.value.range.to).toBe('2026-12-08T10:00:00.000Z');

    await api.getAuditEvent(TOKEN, FORWARD, { db: 'central', id: '102', source: 'event' });
    await api.getAuditEvent(TOKEN, FORWARD, { db: 'kpsi26', id: '7', source: 'change' });
    await api.getAuditChains(TOKEN, FORWARD);
    const opened = await api.openAuditExport(
      TOKEN,
      FORWARD,
      new URLSearchParams('db=central'),
      new AbortController().signal,
    );
    expect(opened.status).toBe('ok');

    const urls = (fetchMock.mock.calls as unknown as Call[]).map((call) => String(call[0]));
    expect(urls).toEqual([
      `${ADMIN_API_URL}/admin/v1/audit/events?db=kpsi26&source=change&from=2026-12-08T11%3A30%3A00.000%2B05%3A30`,
      `${ADMIN_API_URL}/admin/v1/audit/events/102?db=central`,
      `${ADMIN_API_URL}/admin/v1/audit/events/7?db=kpsi26&source=change`,
      `${ADMIN_API_URL}/admin/v1/audit/chains`,
      `${ADMIN_API_URL}/admin/v1/audit/export?db=central`,
    ]);
    for (const [, init] of fetchMock.mock.calls as unknown as Call[]) {
      const headers = new Headers(init.headers);
      // M makes its own request ID (an ID of the caller is never used): the console logs its own.
      expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
      expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
      expect(headers.get('user-agent')).toBe('prb-test/1.0');
      expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
      expect(init.cache).toBe('no-store');
      expect(init.method ?? 'GET').toBe('GET');
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }

    // A bad id or db never goes to M.
    fetchMock.mockClear();
    for (const bad of [
      { db: 'central', id: '../me', source: 'event' as const },
      { db: 'kpsi26;drop', id: '1', source: 'event' as const },
      { db: 'central', id: '0', source: 'event' as const },
    ]) {
      expect((await api.getAuditEvent(TOKEN, FORWARD, bad)).status).toBe('bad_request');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('R1-28 support: getAuditEvent keeps each digit of oldValue and newValue', async () => {
    const body =
      '{"id":"102","database":"central","recordedAt":"2026-12-08T08:00:00.000Z","actorId":"a","actorRole":"super_admin","action":"staff.role_change","objectType":"staff","objectId":"b","ip":"203.0.113.8","device":"prb-test/1.0","reason":"Order 12/2026","orderNo":"PRB/12/2026","requestId":null,"linked":true,"seq":"5","prevHash":"aa","hash":"bb","linkedAt":"2026-12-08T08:00:01.000Z","dbUser":"prb_app","txid":"1000","oldValue":{"n": 9007199254740993, "s": "x"},"newValue":null}';
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(body, { status: 200 }))),
    );
    const api = await load();
    const got = await api.getAuditEvent(TOKEN, FORWARD, {
      db: 'central',
      id: '102',
      source: 'event',
    });
    expect(got.status).toBe('ok');
    if (got.status !== 'ok') return;
    expect(got.value.oldJson).toBe('{"n": 9007199254740993, "s": "x"}');
    expect(got.value.newJson).toBeNull();
    expect(got.value.fields.action).toBe('staff.role_change');
    expect(got.value.fields.seq).toBe('5');
    expect(Object.keys(got.value.fields)).not.toContain('oldValue');
    expect(Object.keys(got.value.fields)).not.toContain('newValue');

    // Source change: oldRow and newRow; rowKey stays a raw text.
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            '{"id":"7","tableName":"application","rowKey":{"id":"A-1"},"oldRow":{"n":12345678901234567},"newRow":{"n":2}}',
            { status: 200 },
          ),
        ),
      ),
    );
    const change = await api.getAuditEvent(TOKEN, FORWARD, {
      db: 'kpsi26',
      id: '7',
      source: 'change',
    });
    expect(change).toEqual({
      status: 'ok',
      value: {
        fields: { id: '7', tableName: 'application', rowKey: '{"id":"A-1"}' },
        oldJson: '{"n":12345678901234567}',
        newJson: '{"n":2}',
      },
    });

    // A 200 body that is not an object: unavailable.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('[1]', { status: 200 }))),
    );
    expect(
      (await api.getAuditEvent(TOKEN, FORWARD, { db: 'central', id: '1', source: 'event' })).status,
    ).toBe('unavailable');
  });

  it('R1-28 support: the list and the detail map 400, 401, 403, 404, 503 and no answer', async () => {
    const api = await load();
    const cases: [Response | Error, unknown][] = [
      [errorAnswer(400, 'bad_request'), { status: 'bad_request' }],
      [errorAnswer(401, 'unauthorized'), { status: 'unauthorized' }],
      [errorAnswer(403, 'forbidden'), { status: 'forbidden' }],
      [errorAnswer(404, 'drive_not_found'), { status: 'not_found', code: 'drive_not_found' }],
      [
        errorAnswer(404, 'audit_event_not_found'),
        { status: 'not_found', code: 'audit_event_not_found' },
      ],
      [new Response('x', { status: 404 }), { status: 'not_found', code: null }],
      [errorAnswer(503, 'audit_database_unavailable'), { status: 'database_unavailable' }],
      [errorAnswer(503, 'service_unavailable'), { status: 'unavailable' }],
      [errorAnswer(500, 'internal_error'), { status: 'unavailable' }],
      [new TypeError('fetch failed'), { status: 'unavailable' }],
    ];
    for (const [answer, expected] of cases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer.clone()),
        ),
      );
      expect(await api.getAuditEvents(TOKEN, FORWARD, new URLSearchParams())).toEqual(expected);
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer.clone()),
        ),
      );
      expect(
        await api.getAuditEvent(TOKEN, FORWARD, { db: 'central', id: '1', source: 'event' }),
      ).toEqual(expected);
    }
  });

  it('TC-R1-28-74 review fix 3: a 400 that names a parameter gives that parameter', async () => {
    const api = await load();
    const cases: [Response, unknown][] = [
      [
        Response.json({ error: 'bad_request', requestId: 'r', field: 'from' }, { status: 400 }),
        { status: 'bad_request', field: 'from' },
      ],
      [
        Response.json({ error: 'bad_request', requestId: 'r', field: 7 }, { status: 400 }),
        { status: 'bad_request' },
      ],
      [errorAnswer(400, 'bad_request'), { status: 'bad_request' }],
      [new Response('x', { status: 400 }), { status: 'bad_request' }],
    ];
    for (const [answer, expected] of cases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(answer.clone())),
      );
      expect(await api.getAuditEvents(TOKEN, FORWARD, new URLSearchParams())).toEqual(expected);
    }
  });

  it('R1-28 support: openAuditExport maps 200, 400, 401, 403, 404, 422, 500, 503 and no answer', async () => {
    const api = await load();
    const cases: [Response | Error, string][] = [
      [errorAnswer(400, 'bad_request'), 'bad_request'],
      [errorAnswer(401, 'unauthorized'), 'unauthorized'],
      [errorAnswer(403, 'forbidden'), 'forbidden'],
      [errorAnswer(404, 'drive_not_found'), 'not_found'],
      [errorAnswer(422, 'export_too_large'), 'too_large'],
      [errorAnswer(500, 'internal_error'), 'unavailable'],
      [errorAnswer(503, 'audit_database_unavailable'), 'unavailable'],
      [new TypeError('fetch failed'), 'unavailable'],
    ];
    for (const [answer, status] of cases) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer))),
      );
      const opened = await api.openAuditExport(
        TOKEN,
        FORWARD,
        new URLSearchParams('db=central'),
        new AbortController().signal,
      );
      expect(opened, status).toEqual({ status });
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response('id,recorded_at\n1,x\n', {
            status: 200,
            headers: {
              'content-type': CSV_TYPE,
              'content-disposition': DISPOSITION,
              'cache-control': 'no-store',
            },
          }),
        ),
      ),
    );
    const opened = await api.openAuditExport(
      TOKEN,
      FORWARD,
      new URLSearchParams('db=central'),
      new AbortController().signal,
    );
    expect(opened.status).toBe('ok');
    if (opened.status !== 'ok') return;
    expect(opened.contentType).toBe(CSV_TYPE);
    expect(opened.contentDisposition).toBe(DISPOSITION);
    expect(await new Response(opened.body).text()).toBe('id,recorded_at\n1,x\n');

    // The signal of the caller aborts the call to M.
    const controller = new AbortController();
    const fetchMock = vi.fn((_url: URL | string, init: RequestInit) => {
      expect(init.signal?.aborted).toBe(false);
      controller.abort();
      expect(init.signal?.aborted).toBe(true);
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(
      await api.openAuditExport(TOKEN, FORWARD, new URLSearchParams(), controller.signal),
    ).toEqual({ status: 'unavailable' });
  });

  it('R1-28 support: openAuditExport gives unavailable for another Content-Type or a Content-Disposition with a path or a new line', async () => {
    const api = await load();
    const answers: Record<string, string>[] = [
      { 'content-type': 'text/html; charset=utf-8', 'content-disposition': DISPOSITION },
      { 'content-type': 'text/csv', 'content-disposition': DISPOSITION },
      { 'content-type': CSV_TYPE },
      {
        'content-type': CSV_TYPE,
        'content-disposition':
          'attachment; filename="../audit-central-20261208T060000Z-20261208T100000Z.csv"',
      },
      {
        'content-type': CSV_TYPE,
        'content-disposition':
          'attachment; filename="audit-cen/tral-20261208T060000Z-20261208T100000Z.csv"',
      },
      {
        'content-type': CSV_TYPE,
        'content-disposition':
          'inline; filename="audit-central-20261208T060000Z-20261208T100000Z.csv"',
      },
      {
        'content-type': CSV_TYPE,
        'content-disposition': `${DISPOSITION}; x=1`,
      },
    ];
    for (const headers of answers) {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response('x', { status: 200, headers }))),
      );
      const opened = await api.openAuditExport(
        TOKEN,
        FORWARD,
        new URLSearchParams(),
        new AbortController().signal,
      );
      expect(opened, JSON.stringify(headers)).toEqual({ status: 'unavailable' });
    }
    // A new line cannot be in a header of a Response; the check of the text refuses it too.
    expect(api.exportDispositionOk(`${DISPOSITION}\r\nx: 1`)).toBe(false);
    expect(api.exportDispositionOk(DISPOSITION)).toBe(true);
    expect(
      api.exportDispositionOk(
        'attachment; filename="audit-changes-kpsi26-20261208T060000Z-20261208T100000Z.csv"',
      ),
    ).toBe(true);
  });
});
