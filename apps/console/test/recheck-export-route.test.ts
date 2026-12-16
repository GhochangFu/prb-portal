// The download route of a full re-check list (R1-55 Task 10): a bad path or query gives a plain
// page with no call to the admin group, each state of openRecheckExport gives its answer, and the
// body of the admin group goes out as a stream with no change. The route logs no content.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { RecheckExportOpened } from '../lib/admin-api.server.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  openRecheckExport: vi.fn(),
}));

const { openRecheckExport } = await import('../lib/admin-api.server.js');
const { GET } = await import('../app/drives/[code]/versions/[version]/recheck/export/route.js');
const openMock = vi.mocked(openRecheckExport);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const TYPE = 'text/csv; charset=utf-8';
const DISPOSITION = 'attachment; filename="recheck-kp_cons_2024-v2-fee-changes.csv"';
const RECHECK_PAGE = '/drives/kp_cons_2024/versions/2/recheck';
const NO_ACCESS = 'You do not have access to this page';

interface Target {
  cookie?: string | null;
  code?: string;
  version?: string;
}

function get(query: string, target: Target = {}): Promise<Response> {
  const { cookie = SESSION, code = 'kp_cons_2024', version = '2' } = target;
  const headers = new Headers({
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const path = `/drives/${encodeURIComponent(code)}/versions/${version}/recheck/export`;
  return GET(new NextRequest(`${ORIGIN}${path}${query}`, { headers }), {
    params: Promise.resolve({ code, version }),
  });
}

const encoder = new TextEncoder();

describe('GET /drives/:code/versions/:version/recheck/export', () => {
  let writes: { mock: { calls: unknown[][] } };

  beforeEach(() => {
    openMock.mockReset();
    writes = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('TC-R1-55-16 the console route proxies the file and logs no content', async () => {
    // (a) The body of M is a stream of 3 chunks; the third comes only after the first is read.
    const chunks = [
      '﻿application_id,status,channel\r\n',
      'A-0001,submitted,online\r\n',
      'B-0002,draft,esahaj\r\n',
    ];
    let releaseThird: () => void = () => undefined;
    const third = new Promise<void>((resolve) => {
      releaseThird = resolve;
    });
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        pulls += 1;
        if (pulls === 3) await third;
        const chunk = chunks[pulls - 1];
        if (chunk === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(chunk));
      },
    });
    openMock.mockResolvedValueOnce({
      status: 'ok',
      contentType: TYPE,
      contentDisposition: DISPOSITION,
      body,
    });
    const res = await get('?list=fee_changes');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(TYPE);
    expect(res.headers.get('content-disposition')).toBe(DISPOSITION);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.has('set-cookie')).toBe(false);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    // No buffer: the first chunk comes before the fake releases the third chunk.
    const first = await reader.read();
    expect(first.value).toEqual(encoder.encode(chunks[0]));
    releaseThird();
    const parts: Uint8Array[] = [first.value as Uint8Array];
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      parts.push(next.value);
    }
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    expect(bytes).toEqual(encoder.encode(chunks.join('')));
    expect(openMock).toHaveBeenCalledTimes(1);
    const [token, forward, code, version, list, signal] = openMock.mock.calls[0] ?? [];
    expect(token).toBe(SESSION);
    expect(forward).toEqual({
      ip: '203.0.113.7',
      userAgent: 'prb-test/1.0',
      requestId: REQUEST_ID,
    });
    expect([code, version, list]).toEqual(['kp_cons_2024', '2', 'fee_changes']);
    expect(signal).toBeInstanceOf(AbortSignal);

    // (b) A bad query: the 400 plain page, no call.
    openMock.mockClear();
    for (const query of [
      '?list=other',
      '?list=fee_changes&x=1',
      '?list=fee_changes&list=fee_changes',
      '',
    ]) {
      const bad = await get(query);
      expect(bad.status, query).toBe(400);
      expect(bad.headers.get('content-type'), query).toBe('text/html; charset=utf-8');
      expect(bad.headers.get('cache-control'), query).toBe('no-store');
      expect(bad.headers.has('content-disposition'), query).toBe(false);
      expect(await bad.text(), query).not.toContain('other');
    }
    expect(openMock).not.toHaveBeenCalled();

    // (c) No cookie, or a cookie that is not a token: the sign-in path, no call.
    for (const cookie of [null, 'bad token!']) {
      const ended = await get('?list=fee_changes', { cookie });
      expect(ended.status, String(cookie)).toBe(303);
      expect(ended.headers.get('location'), String(cookie)).toBe(endedPath(RECHECK_PAGE));
    }
    expect(openMock).not.toHaveBeenCalled();

    // (d) Each other state of openRecheckExport.
    const answer = async (opened: RecheckExportOpened): Promise<Response> => {
      openMock.mockResolvedValueOnce(opened);
      return get('?list=not_eligible');
    };
    const forbidden = await answer({ status: 'forbidden' });
    expect(forbidden.status).toBe(403);
    const forbiddenText = await forbidden.text();
    expect(forbiddenText).toContain(NO_ACCESS);
    const notFound = await answer({ status: 'not_found' });
    expect(notFound.status).toBe(404);
    const notFoundText = await notFound.text();
    expect(notFoundText).toContain('Page not found');
    const unauthorized = await answer({ status: 'unauthorized' });
    expect(unauthorized.status).toBe(303);
    expect(unauthorized.headers.get('location')).toBe(endedPath(RECHECK_PAGE));
    const badRequest = await answer({ status: 'bad_request' });
    expect(badRequest.status).toBe(400);
    const badRequestText = await badRequest.text();
    const unavailable = await answer({ status: 'unavailable' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const unavailableText = await unavailable.text();
    expect(unavailableText).toContain('The action cannot be done now. Try again later.');
    for (const text of [forbiddenText, notFoundText, badRequestText, unavailableText]) {
      expect(text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1|:3101|recheck_not_found|_not_found/);
    }

    // (e) A path code or a version that does not have its form: the 404 plain page, no call.
    openMock.mockClear();
    for (const [code, version] of [
      ["ZZ'--", '2'],
      ['kp_cons_2024', '02'],
    ] as const) {
      const bad = await get('?list=fee_changes', { code, version });
      expect(bad.status, code).toBe(404);
      expect(await bad.text(), code).toContain('Page not found');
    }
    expect(openMock).not.toHaveBeenCalled();

    // The route logs no chunk text, no application ID and no file name.
    const logged = writes.mock.calls.map((call) => String(call[0])).join('');
    for (const secret of ['application_id', 'A-0', 'B-0', DISPOSITION, 'recheck-kp_cons_2024']) {
      expect(logged).not.toContain(secret);
    }
  });
});
