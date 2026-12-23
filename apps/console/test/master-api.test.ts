// The calls of the console server for the master data (R1-107 Task 7): the paths, the headers and
// the body of each call. fetch is a stub: no network.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { MasterQuery, MasterRow } from '../lib/master-view.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const TOKEN = 'A'.repeat(43);
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
};
const CALL = { token: TOKEN, forward: FORWARD };
const ACT = { token: TOKEN, forward: { ...FORWARD, origin: 'https://console.test' } };
const MASTERS = `${ADMIN_API_URL}/admin/v1/master-data`;
const NO_QUERY: MasterQuery = { q: '', parent: '', active: '', cursor: '' };
const VERSION = '2026-12-23T10:11:12.123456Z';
const CURSOR = `${'a'.repeat(20)}.0123456789abcdef`;
const NONE = { status: 404, body: null };

function row(code: string): MasterRow {
  return {
    list: 'subdivisions',
    code,
    nameEn: `Name ${code}`,
    nameBn: 'নাম',
    active: true,
    version: VERSION,
    parent: { code: 'TD1', nameEn: 'Test district' },
    district: null,
    commissionerate: null,
  };
}

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

function stub(answer: () => Response): MockInstance<(url: URL, init: RequestInit) => unknown> {
  const mock = vi.fn((url: URL, init: RequestInit) => {
    void url;
    void init;
    return Promise.resolve(answer());
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

describe('calls of the console server for the master data', () => {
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

  it('TC-R1-107-63 (api) the read calls send the session cookie and only the filters that are set', async () => {
    const page = { items: [row('TS11')], nextCursor: null, total: 1 };
    const mock = stub(() => Response.json(page));
    const api = await load();
    expect(await api.getMasterRows('subdivisions', NO_QUERY, CALL)).toEqual({
      status: 'ok',
      value: page,
    });
    const [url, init] = mock.mock.calls[0] ?? [];
    expect(String(url)).toBe(`${MASTERS}/subdivisions`);
    const headers = new Headers(init?.headers);
    expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);
    expect(init?.cache).toBe('no-store');

    await api.getMasterRows(
      'subdivisions',
      { q: 'a&b', parent: 'TD1', active: 'false', cursor: CURSOR },
      CALL,
    );
    expect(String(mock.mock.calls[1]?.[0])).toBe(
      `${MASTERS}/subdivisions?q=a%26b&parent=TD1&active=false&cursor=${CURSOR}`,
    );
    await api.getMasterRow('states', 'IN-WB', CALL);
    expect(String(mock.mock.calls[2]?.[0])).toBe(`${MASTERS}/states/IN-WB`);
  });

  it('TC-R1-107-63 (api) the states of a read, and no filter value in a log line', async () => {
    const api = await load();
    for (const [status, expected] of [
      [400, 'bad_request'],
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'not_found'],
      [500, 'unavailable'],
    ] as const) {
      stub(() => Response.json({ error: 'x' }, { status }));
      expect(await api.getMasterRows('states', { ...NO_QUERY, q: 'nadia' }, CALL)).toEqual({
        status: expected,
      });
    }
    const line = String(stdout.mock.calls.at(-1)?.[0]);
    expect(line).toContain('admin_api_unavailable');
    expect(line).not.toContain('nadia');
  });

  it('TC-R1-107-63 (api) getMasterOptions gives the rows of 1 page of 100, or null for more', async () => {
    const items = Array.from({ length: 68 }, (_, n) => row(`TS${String(n)}`));
    let mock = stub(() => Response.json({ items, nextCursor: null, total: 68 }));
    const api = await load();
    const all = await api.getMasterOptions('subdivisions', {}, CALL);
    expect(all.status === 'ok' && all.value).toHaveLength(68);
    expect(all).toEqual({ status: 'ok', value: items });
    expect(String(mock.mock.calls[0]?.[0])).toBe(`${MASTERS}/subdivisions?limit=100`);

    await api.getMasterOptions('commissionerates', { active: true }, CALL);
    expect(String(mock.mock.calls[1]?.[0])).toBe(
      `${MASTERS}/commissionerates?limit=100&active=true`,
    );
    expect(mock).toHaveBeenCalledTimes(2);

    mock = stub(() => Response.json({ items, nextCursor: CURSOR, total: 127 }));
    expect(await api.getMasterOptions('subdivisions', {}, CALL)).toEqual({
      status: 'ok',
      value: null,
    });
    expect(mock).toHaveBeenCalledTimes(1);

    stub(() => Response.json({ error: 'forbidden' }, { status: 403 }));
    expect(await api.getMasterOptions('subdivisions', {}, CALL)).toEqual({ status: 'forbidden' });
  });

  it('TC-R1-107-63 (api) actMaster posts the body with a boolean and a null to the route of the action', async () => {
    const mock = stub(() => Response.json({ row: row('TP111') }));
    const api = await load();
    const add = { code: 'TP113', parent: 'TS11', commissionerate: null, nameEn: 'A', nameBn: 'ক' };
    expect(
      await api.actMaster({ list: 'police-stations', code: null, action: 'add' }, add, ACT),
    ).toEqual({ status: 200, body: { row: row('TP111') } });
    const [url, init] = mock.mock.calls[0] ?? [];
    expect(String(url)).toBe(`${MASTERS}/police-stations`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify(add));
    const headers = new Headers(init?.headers);
    expect(headers.get('origin')).toBe('https://console.test');
    expect(headers.get('content-type')).toBe('application/json');

    for (const [action, body] of [
      ['names', { nameEn: 'A', nameBn: 'ক', version: VERSION, reason: 'r' }],
      ['active', { active: false, version: VERSION, reason: 'r' }],
      ['unit', { commissionerate: null, version: VERSION, reason: 'r' }],
    ] as const) {
      await api.actMaster({ list: 'police-stations', code: 'TP111', action }, body, ACT);
      const [to, sent] = mock.mock.calls.at(-1) ?? [];
      expect(String(to)).toBe(`${MASTERS}/police-stations/TP111/${action}`);
      expect(sent?.body).toBe(JSON.stringify(body));
    }
  });

  it('TC-R1-107-63 (api) a bad list, code or action makes no call', async () => {
    const mock = stub(() => Response.json({}));
    const api = await load();
    expect(await api.getMasterRows('../x' as 'states', NO_QUERY, CALL)).toEqual({
      status: 'not_found',
    });
    expect(await api.getMasterOptions('States' as 'states', {}, CALL)).toEqual({
      status: 'not_found',
    });
    for (const [list, code] of [
      ['districts', 'td1'],
      ['districts', '../TD1'],
      ['states', 'TD1'],
      ['States', 'IN-WB'],
    ] as const) {
      expect(await api.getMasterRow(list as 'states', code, CALL)).toEqual({ status: 'not_found' });
      expect(
        await api.actMaster({ list: list as 'states', code, action: 'names' }, {}, ACT),
      ).toEqual(NONE);
    }
    // A unit only for a police station, a code for each action but the add, no code for the add.
    for (const target of [
      { list: 'subdivisions', code: 'TS11', action: 'unit' },
      { list: 'subdivisions', code: null, action: 'names' },
      { list: 'subdivisions', code: 'TS11', action: 'add' },
      { list: 'subdivisions', code: 'TS11', action: 'toString' as 'add' },
    ] as const) {
      expect(await api.actMaster(target, {}, ACT), JSON.stringify(target)).toEqual(NONE);
    }
    expect(mock).not.toHaveBeenCalled();
  });

  it('TC-R1-107-63 (api) openMasterExport accepts only the JSON file of the admin group', async () => {
    const type = 'application/json; charset=utf-8';
    const name = 'attachment; filename="masters-20261223T101112Z.json"';
    const open = async (status: number, headers: Record<string, string>, body = '{"a":1}') => {
      const mock = stub(() => new Response(body, { status, headers }));
      const opened = await (await load()).openMasterExport(CALL, new AbortController().signal);
      expect(String(mock.mock.calls[0]?.[0])).toBe(`${MASTERS}/export`);
      return opened;
    };
    const good = { 'content-type': type, 'content-disposition': name };
    const ok = await open(200, good);
    expect(ok).toMatchObject({ status: 'ok', contentType: type, contentDisposition: name });
    if (ok.status === 'ok') expect(await new Response(ok.body).text()).toBe('{"a":1}');

    for (const bad of [
      { ...good, 'content-type': 'text/html' },
      { ...good, 'content-disposition': 'attachment; filename="masters-x.json"' },
      { ...good, 'content-disposition': 'inline' },
      { 'content-type': type },
    ]) {
      expect(await open(200, bad), JSON.stringify(bad)).toEqual({ status: 'unavailable' });
    }
    const json = { 'content-type': 'application/json' };
    expect(await open(409, json, '{"error":"master_wb_required"}')).toEqual({
      status: 'load_first',
    });
    expect(await open(409, json, '{"error":"zz"}')).toEqual({ status: 'unavailable' });
    expect(await open(401, json)).toEqual({ status: 'unauthorized' });
    expect(await open(403, json)).toEqual({ status: 'forbidden' });
    expect(await open(500, json)).toEqual({ status: 'unavailable' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    expect(await (await load()).openMasterExport(CALL, new AbortController().signal)).toEqual({
      status: 'unavailable',
    });
  });
});
