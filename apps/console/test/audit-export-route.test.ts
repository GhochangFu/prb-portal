// The export route of the audit log (R1-28 Task 12): a bad query gives a 400 page with no call to
// the admin group, each state of openAuditExport gives its answer, and the body of the admin group
// goes out with no change.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { AuditExportOpened } from '../lib/admin-api.server.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  openAuditExport: vi.fn(),
}));

const { openAuditExport } = await import('../lib/admin-api.server.js');
const { GET } = await import('../app/audit-log/export/route.js');
const openMock = vi.mocked(openAuditExport);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const FILTER = 'from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30';
const LIST = '/audit-log?from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30';
const BAD_FILTER = 'The filter is not valid. Check the values and try again.';
const TYPE = 'text/csv; charset=utf-8';
const DISPOSITION = 'attachment; filename="audit-central-20261208T060000Z-20261208T100000Z.csv"';

function get(query: string, cookie: string | null = SESSION): Promise<Response> {
  const headers = new Headers({
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d',
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return GET(new NextRequest(`${ORIGIN}/audit-log/export?${query}`, { headers }));
}

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

describe('GET /audit-log/export', () => {
  beforeEach(() => {
    openMock.mockReset();
  });

  it('R1-28 support: a bad query gives a 400 page and no call to M', async () => {
    for (const query of [
      'db=kpsi26;drop',
      `${FILTER}&limit=3`,
      `${FILTER}&cursor=abc.0123456789abcdef`,
      `${FILTER}&sort=id`,
      'actorRole=boss',
      'from=yesterday&to=2026-12-08T15:30:00.000%2B05:30',
      'db=central&db=kpsi26',
    ]) {
      const res = await get(query);
      expect(res.status, query).toBe(400);
      expect(res.headers.get('content-type'), query).toBe('text/html; charset=utf-8');
      expect(res.headers.get('cache-control'), query).toBe('no-store');
      const body = await res.text();
      expect(body, query).toContain(BAD_FILTER);
      expect(body, query).not.toContain('drop');
    }
    expect(openMock).not.toHaveBeenCalled();
  });

  it('R1-28 support: each state of openAuditExport gives its answer', async () => {
    const answer = async (opened: AuditExportOpened, query = FILTER): Promise<Response> => {
      openMock.mockResolvedValueOnce(opened);
      return get(query);
    };

    const ok = await answer({
      status: 'ok',
      contentType: TYPE,
      contentDisposition: DISPOSITION,
      body: stream(['a']),
    });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe(TYPE);
    expect(ok.headers.get('content-disposition')).toBe(DISPOSITION);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await ok.text()).toBe('a');
    // The call: the API query of the filter, the session, the browser values and the signal.
    const [token, forward, query, signal] = openMock.mock.calls[0] ?? [];
    expect(token).toBe(SESSION);
    expect(forward).toEqual({
      ip: '203.0.113.7',
      userAgent: 'prb-test/1.0',
      requestId: '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d',
    });
    expect(query?.get('from')).toBe('2026-12-08T11:30:00.000+05:30');
    expect(query?.get('to')).toBe('2026-12-08T15:30:00.000+05:30');
    expect(query?.has('limit')).toBe(false);
    expect(signal).toBeInstanceOf(AbortSignal);

    const tooLarge = await answer({ status: 'too_large' });
    expect(tooLarge.status).toBe(303);
    expect(tooLarge.headers.get('location')).toBe(`${LIST}&notice=export-too-large`);

    const unavailable = await answer({ status: 'unavailable' });
    expect(unavailable.status).toBe(303);
    expect(unavailable.headers.get('location')).toBe(`${LIST}&notice=export-failed`);

    const other = await answer(
      { status: 'unavailable' },
      'db=kpsi26&actorRole=candidate&source=change',
    );
    expect(other.headers.get('location')).toBe(
      '/audit-log?db=kpsi26&actorRole=candidate&source=change&notice=export-failed',
    );

    const bad = await answer({ status: 'bad_request' });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain(BAD_FILTER);

    const ended = await answer({ status: 'unauthorized' });
    expect(ended.status).toBe(303);
    expect(ended.headers.get('location')).toBe(endedPath(LIST));

    const forbidden = await answer({ status: 'forbidden' });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.text()).toContain('You do not have access to this page');

    const notFound = await answer({ status: 'not_found' });
    expect(notFound.status).toBe(404);
    expect(await notFound.text()).toContain('Drive not found');

    // No session cookie: the sign-in, no call.
    openMock.mockClear();
    const noCookie = await get(FILTER, null);
    expect(noCookie.status).toBe(303);
    expect(noCookie.headers.get('location')).toMatch(/^\/sign-in\/ended\?returnTo=/);
    expect(openMock).not.toHaveBeenCalled();
  });

  it('R1-28 support: the body of M goes out with no change', async () => {
    const chunks = ['﻿id,recorded_at\r\n', '102,2026-12-08T08:00:00.000Z\r\n', 'শেখ,"a""b"\r\n'];
    const body = stream(chunks);
    openMock.mockResolvedValueOnce({
      status: 'ok',
      contentType: TYPE,
      contentDisposition: DISPOSITION,
      body,
    });
    const res = await get(FILTER);
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes).toEqual(new TextEncoder().encode(chunks.join('')));
  });
});
