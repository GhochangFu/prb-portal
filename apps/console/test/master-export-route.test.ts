// GET /master-data/export (R1-107 Task 7): the file of the admin group goes out with no change, and
// each refusal goes back to /master-data with a notice of a closed list.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  openMasterExport: vi.fn(),
}));

const { openMasterExport } = await import('../lib/admin-api.server.js');
const { GET } = await import('../app/master-data/export/route.js');
const openMock = vi.mocked(openMasterExport);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const TYPE = 'application/json; charset=utf-8';
const DISPOSITION = 'attachment; filename="masters-20261223T101112Z.json"';

function get(query = '', cookie: string | null = SESSION): Promise<Response> {
  const headers = new Headers({
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return GET(new NextRequest(`${ORIGIN}/master-data/export${query}`, { headers }));
}

describe('GET /master-data/export', () => {
  beforeEach(() => {
    openMock.mockReset();
  });

  it('TC-R1-107-63 (export) the bytes and the headers of the file go out with no change', async () => {
    const text = '{"nameBn":"কোতোয়ালি"}\n';
    const body = new Response(text).body;
    if (body === null) throw new Error('no body');
    openMock.mockResolvedValueOnce({
      status: 'ok',
      contentType: TYPE,
      contentDisposition: DISPOSITION,
      body,
    });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(TYPE);
    expect(res.headers.get('content-disposition')).toBe(DISPOSITION);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from(text));
    const [call, signal] = openMock.mock.calls[0] ?? [];
    expect(call).toEqual({
      token: SESSION,
      forward: { ip: '203.0.113.7', userAgent: 'prb-test/1.0', requestId: REQUEST_ID },
    });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it('TC-R1-107-63 (export) each refusal gives its answer with no detail', async () => {
    for (const [status, location] of [
      ['load_first', '/master-data?notice=load-first'],
      ['unavailable', '/master-data?notice=export-failed'],
      ['unauthorized', endedPath('/master-data')],
    ] as const) {
      openMock.mockResolvedValueOnce({ status });
      const res = await get();
      expect(res.status, status).toBe(303);
      expect(res.headers.get('location'), status).toBe(location);
      expect(res.headers.get('cache-control'), status).toBe('no-store');
    }
    openMock.mockResolvedValueOnce({ status: 'forbidden' });
    const refused = await get();
    expect(refused.status).toBe(403);
    expect(await refused.text()).toContain('You do not have access to this page');
  });

  it('TC-R1-107-63 (export) a query key gives 400 and no session gives the sign-in, with no call', async () => {
    const bad = await get('?list=states');
    expect(bad.status).toBe(400);
    expect(bad.headers.get('cache-control')).toBe('no-store');
    for (const cookie of [null, 'abc']) {
      const res = await get('', cookie);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(endedPath('/master-data'));
    }
    expect(openMock).not.toHaveBeenCalled();
  });
});
