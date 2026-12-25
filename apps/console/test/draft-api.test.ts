// The calls of the console server for the configuration drafts (R1-108 Task 6): the paths, the
// headers and the JSON body of each call. fetch is a stub: no network.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const DRAFTS = `${ADMIN_API_URL}/admin/v1/drive-drafts`;
const TOKEN = 'A'.repeat(43);
const ID = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d',
};
const ACT = { token: TOKEN, forward: { ...FORWARD, origin: 'https://console.test' } };
const NONE = { status: 404, body: null };

type Fetch = (url: URL, init: RequestInit) => Promise<Response>;

async function load(): Promise<typeof import('../lib/admin-api.server.js')> {
  vi.resetModules();
  return import('../lib/admin-api.server.js');
}

function stub(answer: () => Response): MockInstance<Fetch> {
  const mock = vi.fn<Fetch>(() => Promise.resolve(answer()));
  vi.stubGlobal('fetch', mock);
  return mock;
}

describe('calls of the console server for the configuration drafts', () => {
  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('TC-R1-108-55 (client) actDraft posts a list and a number with the Origin of the browser', async () => {
    const mock = stub(() => Response.json({ id: ID }));
    const api = await load();
    const posts = [{ from: 0, code: 'si', nameEn: 'A', nameBn: 'ক', total: 100 }];
    const body = { revision: 3, part: 'posts', posts };
    expect(await api.actDraft({ id: ID.toUpperCase(), action: 'posts' }, body, ACT)).toEqual({
      status: 200,
      body: { id: ID },
    });
    const [url, init] = mock.mock.calls[0] ?? [];
    expect(String(url)).toBe(`${DRAFTS}/${ID}/basic`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual(body);
    const headers = new Headers(init?.headers);
    expect(headers.get('origin')).toBe('https://console.test');
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${TOKEN}`);

    for (const action of ['names', 'dates', 'edit-window', 'fees'] as const) {
      await api.actDraft({ id: ID, action }, {}, ACT);
      expect(String(mock.mock.calls.at(-1)?.[0]), action).toBe(`${DRAFTS}/${ID}/basic`);
    }
    await api.actDraft({ id: null, action: 'start' }, {}, ACT);
    expect(String(mock.mock.calls.at(-1)?.[0])).toBe(DRAFTS);
    await api.actDraft({ id: ID, action: 'discard' }, {}, ACT);
    expect(String(mock.mock.calls.at(-1)?.[0])).toBe(`${DRAFTS}/${ID}/discard`);
    for (const [action, end] of [
      ['seat-matrix', 'seat-matrix'],
      ['accept', 'results/accept'],
      ['send', 'send'],
      ['cancel', 'send/cancel'],
      ['next-version', 'next-version'],
    ] as const) {
      await api.actDraft({ id: ID, action }, {}, ACT);
      expect(String(mock.mock.calls.at(-1)?.[0]), action).toBe(`${DRAFTS}/${ID}/${end}`);
    }
  });

  it('TC-R1-108-55 (client) a bad ID or an action of the other route makes no call', async () => {
    const mock = stub(() => Response.json({}));
    const api = await load();
    for (const id of ['', 'x', `${ID}/..`, `${ID}\n`]) {
      expect(await api.actDraft({ id, action: 'names' }, {}, ACT), id).toEqual(NONE);
      expect(await api.getDraft(TOKEN, FORWARD, id), id).toEqual({ status: 'not_found' });
      expect(await api.getDraftCheck(TOKEN, FORWARD, id), id).toEqual({ status: 'not_found' });
      expect(await api.getDraftMatrix(TOKEN, FORWARD, id), id).toEqual({ status: 'not_found' });
      expect(await api.getDraftResults(TOKEN, FORWARD, id), id).toEqual({ status: 'not_found' });
    }
    expect(await api.actDraft({ id: null, action: 'names' }, {}, ACT)).toEqual(NONE);
    expect(await api.actDraft({ id: ID, action: 'start' }, {}, ACT)).toEqual(NONE);
    expect(await api.actDraft({ id: ID, action: 'toString' as 'names' }, {}, ACT)).toEqual(NONE);
    expect(mock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-55 (client) the reads of the list, the draft, the check, the matrix and the results', async () => {
    const mock = stub(() => Response.json({ drafts: [] }));
    const api = await load();
    expect(await api.getDrafts(TOKEN, FORWARD)).toEqual({ status: 'ok', value: { drafts: [] } });
    await api.getDraft(TOKEN, FORWARD, ID);
    await api.getDraftCheck(TOKEN, FORWARD, ID.toUpperCase());
    await api.getDraftMatrix(TOKEN, FORWARD, ID.toUpperCase());
    await api.getDraftResults(TOKEN, FORWARD, ID.toUpperCase());
    expect(mock.mock.calls.map(([url]) => String(url))).toEqual([
      DRAFTS,
      `${DRAFTS}/${ID}`,
      `${DRAFTS}/${ID}/check`,
      `${DRAFTS}/${ID}/seat-matrix`,
      `${DRAFTS}/${ID}/results`,
    ]);
  });
});
