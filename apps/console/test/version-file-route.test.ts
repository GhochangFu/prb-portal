// The download route of a file of a recorded version (R1-108 Task 22): a bad path gives a plain page
// with no call to the admin group, and each answer of openVersionFile gives its page. The route logs
// no content.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  openVersionFile: vi.fn(),
}));

const { openVersionFile } = await import('../lib/admin-api.server.js');
const { GET } = await import('../app/drives/[code]/versions/[version]/files/[name]/route.js');
const openMock = vi.mocked(openVersionFile);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const TYPE = 'application/json; charset=utf-8';
const DISPOSITION = 'attachment; filename="v2.json"';
const PAGE = '/drives/kp_cons_2024/versions/2';

interface Target {
  cookie?: string | null;
  code?: string;
  version?: string;
  name?: string;
}

function get(target: Target = {}): Promise<Response> {
  const { cookie = SESSION, code = 'kp_cons_2024', version = '2', name = 'config' } = target;
  const headers = new Headers({
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return GET(new NextRequest(`${ORIGIN}${PAGE}/files/config`, { headers }), {
    params: Promise.resolve({ code, version, name }),
  });
}

describe('GET /drives/:code/versions/:version/files/:name', () => {
  let writes: { mock: { calls: unknown[][] } };

  beforeEach(() => {
    openMock.mockReset();
    writes = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TC-R1-108-86 (console) the bytes of the admin group, no-store and nosniff', async () => {
    const bytes = new TextEncoder().encode('{\n  "nameBn": "কলকাতা পুলিশ"\n}\n');
    openMock.mockResolvedValueOnce({
      status: 'ok',
      contentType: TYPE,
      contentDisposition: DISPOSITION,
      body: new Blob([bytes]).stream(),
    });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(TYPE);
    expect(res.headers.get('content-disposition')).toBe(DISPOSITION);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.has('set-cookie')).toBe(false);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    const [token, forward, ...rest] = openMock.mock.calls[0] ?? [];
    expect(token).toBe(SESSION);
    expect(forward).toEqual({
      ip: '203.0.113.7',
      userAgent: 'prb-test/1.0',
      requestId: REQUEST_ID,
    });
    expect(rest.slice(0, 3)).toEqual(['kp_cons_2024', '2', 'config']);
    expect(rest[3]).toBeInstanceOf(AbortSignal);
    expect(writes.mock.calls.map((call) => String(call[0])).join('')).not.toContain('nameBn');
  });

  it('TC-R1-108-86 (console) no session gives the sign-in; each other answer a plain page', async () => {
    for (const cookie of [null, 'bad token!']) {
      const ended = await get({ cookie });
      expect(ended.status).toBe(303);
      expect(ended.headers.get('location')).toBe(endedPath(PAGE));
    }
    // A path that does not have its form, or a name outside the closed list.
    for (const target of [
      { code: "ZZ'--" },
      { version: '02' },
      { name: 'v2.json' },
      { name: '../x' },
      { name: 'toString' },
    ]) {
      const bad = await get(target);
      expect(bad.status, JSON.stringify(target)).toBe(404);
      expect(await bad.text()).toContain('Page not found');
    }
    expect(openMock).not.toHaveBeenCalled();

    openMock.mockResolvedValueOnce({ status: 'unauthorized' });
    const unauthorized = await get();
    expect(unauthorized.status).toBe(303);
    expect(unauthorized.headers.get('location')).toBe(endedPath(PAGE));
    for (const [answer, status, text] of [
      ['forbidden', 403, 'You do not have access to this page'],
      ['not_found', 404, 'This version does not have this file.'],
      ['unavailable', 503, 'The action cannot be done now. Try again later.'],
    ] as const) {
      openMock.mockResolvedValueOnce({ status: answer });
      const res = await get();
      expect(res.status).toBe(status);
      expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.has('content-disposition')).toBe(false);
      const body = await res.text();
      expect(body).toContain(text);
      expect(body).not.toMatch(/_not_found|127\.0\.0\.1|:3101/);
    }
  });
});
