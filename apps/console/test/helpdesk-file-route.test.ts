// The file route of the helpdesk (R1-25 Task 12): GET /helpdesk/candidates/<id>/files/<drive>/
// <slot> asks the admin group for a signed read link and answers 303 to it, with no-store and
// no-referrer and an empty body. A bad path part makes no call. Each answer of the admin group
// has its page. No log line and no page has the link. HEAD gives 405 with no call.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { SLOT, SLOT_PATH } from '../lib/helpdesk-view.js';
import { endedPath } from '../lib/session-ended.js';

const ADMIN_API_URL = 'http://api-internal.test:3101';
const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const REQUEST_ID = '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f';
const LINK =
  'http://store.test:8333/prb-files-test/files/kpsi26/abcdefghijklmnopqrstuvwxyz?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=60&X-Amz-Signature=00ff';
const PATTERN = '/admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link';

type Parts = { candidateId: string; driveCode: string; slot: string };
type StdoutSpy = MockInstance<typeof process.stdout.write>;

async function route(): Promise<
  typeof import('../app/helpdesk/candidates/[candidateId]/files/[driveCode]/[slot]/route.js')
> {
  vi.resetModules();
  return import('../app/helpdesk/candidates/[candidateId]/files/[driveCode]/[slot]/route.js');
}

function pathOf(parts: Parts): string {
  return `/helpdesk/candidates/${parts.candidateId}/files/${parts.driveCode}/${parts.slot}`;
}

function requestOf(parts: Parts, method = 'GET', cookie: string | null = SESSION): NextRequest {
  const headers = new Headers({
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return new NextRequest(`${ORIGIN}${pathOf(parts)}`, { method, headers });
}

async function get(parts: Parts, cookie: string | null = SESSION): Promise<Response> {
  const { GET } = await route();
  return GET(requestOf(parts, 'GET', cookie), { params: Promise.resolve(parts) });
}

const PHOTO: Parts = { candidateId: ID, driveCode: 'kpsi26', slot: 'photo' };

function logText(spy: StdoutSpy): string {
  return spy.mock.calls.map((call) => String(call[0])).join('');
}

function logLines(spy: StdoutSpy): Record<string, unknown>[] {
  return spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
}

describe('GET /helpdesk/candidates/<id>/files/<drive>/<slot>', () => {
  let stdout: StdoutSpy;
  let fetchMock: ReturnType<
    typeof vi.fn<(url: URL | string, init?: RequestInit) => Promise<Response>>
  >;

  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    fetchMock = vi.fn<(url: URL | string, init?: RequestInit) => Promise<Response>>();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function answer(status: number, body: unknown): void {
    fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
  }

  it('TC-R1-25-62 (unit) ok: 303 to the link with no-store, no-referrer and an empty body', async () => {
    answer(200, { slot: 'photo', url: LINK, expiresAt: '2026-12-16T10:01:00.000Z' });
    const res = await get({ ...PHOTO, candidateId: ID.toUpperCase() });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(LINK);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(await res.text()).toBe('');

    // 1 call: the link route of the admin group with the lower-case ID, the cookie, the
    // User-Agent and the client address.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL | string, RequestInit];
    expect(String(url)).toBe(
      `${ADMIN_API_URL}/admin/v1/helpdesk/candidates/${ID}/files/kpsi26/photo/link`,
    );
    const headers = new Headers(init.headers);
    expect([...headers.keys()].sort()).toEqual(['cookie', 'user-agent', 'x-forwarded-for']);
    expect(headers.get('cookie')).toBe(`__Host-prb_staff=${SESSION}`);
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(logText(stdout)).toBe('');
  });

  it('TC-R1-25-62 (unit) a document slot goes to the admin group as it is', async () => {
    answer(200, {
      slot: 'document.madhyamik_admit',
      url: LINK,
      expiresAt: '2026-12-16T10:01:00.000Z',
    });
    const res = await get({ ...PHOTO, slot: 'document.madhyamik_admit' });
    expect(res.status).toBe(303);
    const [url] = fetchMock.mock.calls[0] as [URL | string];
    expect(String(url)).toBe(
      `${ADMIN_API_URL}/admin/v1/helpdesk/candidates/${ID}/files/kpsi26/document.madhyamik_admit/link`,
    );
  });

  it('TC-R1-25-62 (unit) each answer of the admin group gives its page; no page and no log line has the link', async () => {
    const cases: [number, unknown, number, string][] = [
      [400, { error: 'bad_request', requestId: 'x' }, 400, 'The file address is not valid'],
      [403, { error: 'forbidden', requestId: 'x' }, 403, 'You do not have access to this page'],
      [403, { error: 'password_change_required' }, 403, 'You do not have access to this page'],
      [404, { error: 'drive_not_found', requestId: 'x' }, 404, 'Drive not found'],
      [404, { error: 'slot_not_found', requestId: 'x' }, 404, 'File not found'],
      [404, { error: 'file_not_found', requestId: 'x' }, 404, 'File not found'],
      [404, { error: 'candidate_not_found' }, 404, 'File not found'],
      [404, null, 404, 'File not found'],
      [
        503,
        { error: 'storage_unavailable', retryAfterSeconds: 30 },
        503,
        'The file cannot be opened now. Try again later.',
      ],
      [
        503,
        { error: 'drive_unavailable', retryAfterSeconds: 30 },
        503,
        'The file cannot be opened now. Try again later.',
      ],
      [500, { error: 'internal_error' }, 503, 'The file cannot be opened now. Try again later.'],
      // A 200 with no http or https link: no redirect.
      [
        200,
        { slot: 'photo', url: 'javascript:alert(1)' },
        503,
        'The file cannot be opened now. Try again later.',
      ],
      [200, { slot: 'photo', url: 42 }, 503, 'The file cannot be opened now. Try again later.'],
      [200, { slot: 'photo' }, 503, 'The file cannot be opened now. Try again later.'],
    ];
    for (const [status, body, expected, heading] of cases) {
      const label = `${String(status)} ${JSON.stringify(body)}`;
      answer(status, body);
      const res = await get(PHOTO);
      expect(res.status, label).toBe(expected);
      expect(res.headers.get('location'), label).toBeNull();
      expect(res.headers.get('content-type'), label).toBe('text/html; charset=utf-8');
      expect(res.headers.get('cache-control'), label).toBe('no-store');
      expect(res.headers.get('referrer-policy'), label).toBe('no-referrer');
      const page = await res.text();
      expect(page, label).toContain(`<h1>${heading}</h1>`);
      expect(page, label).toContain(`Request ID: ${REQUEST_ID}`);
      expect(page, label).not.toContain('X-Amz-');
      expect(page, label).not.toContain('error');
    }
    // A 200 with a bad link and a status of no known meaning: 1 log line with the route pattern.
    const lines = logLines(stdout);
    expect(lines.map((line) => [line.event, line.path, line.status])).toEqual([
      ['admin_api_unavailable', PATTERN, 500],
      ['admin_api_unavailable', PATTERN, 200],
      ['admin_api_unavailable', PATTERN, 200],
      ['admin_api_unavailable', PATTERN, 200],
    ]);
    for (const line of lines) {
      expect(Object.keys(line).sort()).toEqual(['event', 'path', 'requestId', 'status', 'time']);
    }
    expect(logText(stdout)).not.toContain(ID);
    expect(logText(stdout)).not.toContain('X-Amz-');
    expect(logText(stdout)).not.toContain('javascript');
  });

  it('TC-R1-25-62 (unit) a network error gives 503 and 1 log line with no link and no ID', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError(`fetch failed ${LINK}`));
    const res = await get(PHOTO);
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('The file cannot be opened now. Try again later.');
    const lines = logLines(stdout);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: 'admin_api_unavailable',
      path: PATTERN,
      errorName: 'TypeError',
      requestId: REQUEST_ID,
    });
    expect(logText(stdout)).not.toContain('X-Amz-');
    expect(logText(stdout)).not.toContain(ID);
  });

  it('TC-R1-25-62 (unit) 401 of the admin group and no valid cookie: 303 to the ended path', async () => {
    answer(401, { error: 'unauthorized' });
    const ended = await get(PHOTO);
    expect(ended.status).toBe(303);
    expect(ended.headers.get('location')).toBe(endedPath(pathOf(PHOTO)));
    expect(ended.headers.get('cache-control')).toBe('no-store');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    for (const cookie of [null, 'short', `${'A'.repeat(42)}!`]) {
      const res = await get(PHOTO, cookie);
      expect(res.status, String(cookie)).toBe(303);
      expect(res.headers.get('location'), String(cookie)).toBe(endedPath(pathOf(PHOTO)));
    }
    // No call for a request with no valid cookie.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-25-62 (unit) a bad path part makes no call: 400 page', async () => {
    const bad: Parts[] = [
      { ...PHOTO, slot: 'photo%2F..' },
      { ...PHOTO, slot: 'photo/..' },
      { ...PHOTO, slot: '..' },
      { ...PHOTO, slot: '.' },
      { ...PHOTO, slot: '.photo' },
      { ...PHOTO, slot: 'photo?x=1' },
      { ...PHOTO, slot: 'document.a-b' },
      { ...PHOTO, slot: 'phöto' },
      { ...PHOTO, slot: '' },
      { ...PHOTO, driveCode: 'KPSI26' },
      { ...PHOTO, driveCode: 'kpsi26;drop' },
      { ...PHOTO, driveCode: `k${'a'.repeat(53)}` },
      { ...PHOTO, candidateId: '00000000-0000-0000-0000-000000000000' },
      { ...PHOTO, candidateId: 'not-an-id' },
    ];
    for (const parts of bad) {
      const res = await get(parts);
      expect(res.status, JSON.stringify(parts)).toBe(400);
      expect(await res.text(), JSON.stringify(parts)).toContain(
        '<h1>The file address is not valid</h1>',
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logText(stdout)).toBe('');
  });

  it('TC-R1-25-62 (unit) the slot rule of parseSlot: a text of slot characters goes to the admin group', async () => {
    // document.Caste (a document ID with a capital letter), Photo and video: the admin group
    // decides (404 file_not_found or slot_not_found); the console does not answer them alone.
    for (const slot of ['document.Caste', 'Photo', 'video', 'signature']) {
      answer(404, { error: slot === 'document.Caste' ? 'file_not_found' : 'slot_not_found' });
      const res = await get({ ...PHOTO, slot });
      expect(res.status, slot).toBe(404);
      expect(await res.text(), slot).toContain('<h1>File not found</h1>');
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
    // A drive code of the right form that the admin group does not know.
    answer(404, { error: 'drive_not_found' });
    const res = await get({ ...PHOTO, driveCode: 'zz99' });
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('<h1>Drive not found</h1>');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('TC-R1-25-62 (unit) HEAD, POST, PUT and DELETE give 405 with no call', async () => {
    const mod = await route();
    for (const method of ['HEAD', 'POST', 'PUT', 'DELETE'] as const) {
      const handler = mod[method];
      const res = handler();
      expect(res.status, method).toBe(405);
      expect(res.headers.get('allow'), method).toBe('GET');
      expect(await res.text(), method).toBe('');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-25-62 (unit) the slot characters of a path follow files-read.ts of the API', () => {
    const api = readFileSync(
      fileURLToPath(new URL('../../api/src/helpdesk/files-read.ts', import.meta.url)),
      'utf8',
    );
    const characters = /const SLOT_CHARACTERS = \/\^\[([^\]]+)\]\+\$\/;/.exec(api)?.[1];
    expect(characters).toBe('A-Za-z0-9_.');
    expect(SLOT_PATH.source).toBe(`^[A-Za-z][${String(characters)}]*$`);
    // Each slot of SLOT is a SLOT_PATH.
    for (const slot of ['photo', 'signature', 'document.madhyamik_admit', 'document.Caste']) {
      expect(SLOT.test(slot), slot).toBe(true);
      expect(SLOT_PATH.test(slot), slot).toBe(true);
    }
  });
});
