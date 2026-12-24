// The calls and the route handlers of the staff lock page (R1-116): each handler checks the path, the
// session cookie, the form token of the action and the form before a call. The admin group is a
// fetch stub.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { POST as actPost } from '../app/contact-changes/candidates/[candidateId]/lock/act/route.js';
import { POST as renewPost } from '../app/contact-changes/candidates/[candidateId]/lock/renew/route.js';
import { lockTokenOf } from '../lib/form-token.server.js';
import { getLockState } from '../lib/lock-api.server.js';

const API = 'http://api-internal.test:3101';
const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const CANDIDATE = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const REASON = 'Taken over, ticket 7120';

let answers: Response[] = [];
let calls: { url: string; init: RequestInit }[] = [];
let stdout: MockInstance<typeof process.stdout.write>;

beforeEach(() => {
  vi.stubEnv('ADMIN_API_URL', API);
  vi.stubEnv('TRUST_PROXY_HOPS', '1');
  answers = [];
  calls = [];
  vi.stubGlobal('fetch', (url: URL | string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = answers.shift();
    return next === undefined ? Promise.reject(new TypeError('no answer')) : Promise.resolve(next);
  });
  stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function request(body: unknown, cookie: string | null = SESSION): NextRequest {
  const headers = new Headers({
    'content-type': 'application/json',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
    origin: ORIGIN,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return new NextRequest(`${ORIGIN}/contact-changes/x`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

const paramsOf = (candidateId: string) => ({ params: Promise.resolve({ candidateId }) });
const act = (body: unknown, cookie?: string | null, id = CANDIDATE) =>
  actPost(request(body, cookie), paramsOf(id));
const token = (action: 'lock' | 'unlock') => lockTokenOf(SESSION, CANDIDATE, action);

describe('the staff lock routes of the console', () => {
  it('TC-R1-116-44 (route) the lock and the unlock send 1 call with only the reason', async () => {
    for (const [action, kind] of [
      ['lock', 'locked'],
      ['unlock', 'unlocked'],
    ] as const) {
      calls = [];
      answers = [new Response(null, { status: 204 })];
      const res = await act({
        token: token(action),
        action,
        reason: ` ${REASON} `,
        confirm: 'yes',
      });
      expect([res.status, await res.json()]).toEqual([200, { kind }]);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(calls.map(({ url }) => url)).toEqual([
        `${API}/admin/v1/candidate-locks/${CANDIDATE}/${action}`,
      ]);
      expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ reason: REASON });
      expect(new Headers(calls[0]?.init.headers).get('origin')).toBe(ORIGIN);
    }
  });

  it('TC-R1-116-44 (checks) no call without a session, the token of the action, a path, a reason and a confirmation', async () => {
    const good = { token: token('lock'), action: 'lock', reason: REASON, confirm: 'yes' };
    expect((await act(good, null)).status).toBe(401);
    expect((await act({ ...good, token: token('unlock') })).status).toBe(403);
    expect((await act({ ...good, token: undefined })).status).toBe(403);
    expect((await act({ ...good, action: 'x' })).status).toBe(400);
    expect((await act(good, SESSION, 'x')).status).toBe(404);
    expect((await act({ ...good, reason: '' })).status).toBe(400);
    expect((await act({ ...good, confirm: '' })).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('TC-R1-116-44 (code step) the renew takes the token of each form and sends only the code', async () => {
    const renew = (body: unknown, id = CANDIDATE) => renewPost(request(body), paramsOf(id));
    for (const action of ['lock', 'unlock'] as const) {
      answers = [new Response(null, { status: 204 })];
      const res = await renew({ token: token(action), code: '123456' });
      expect(await res.json()).toEqual({ kind: 'renewed' });
    }
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ code: '123456' });
    expect((await renew({ token: 'x', code: '123456' })).status).toBe(403);
    expect((await renew({ token: token('lock'), code: '123456' }, 'x')).status).toBe(404);
    expect(calls).toHaveLength(2);
  });

  it('TC-R1-116-16 (console) no log line of a failed call has the reason', async () => {
    const res = await act({ token: token('lock'), action: 'lock', reason: REASON, confirm: 'yes' });
    expect([res.status, await res.json()]).toEqual([
      502,
      { kind: 'error', code: 'unavailable', requestId: REQUEST_ID },
    ]);
    expect(JSON.stringify(stdout.mock.calls)).not.toContain(REASON);
  });

  it('TC-R1-116-43 (read) the state comes from the admin group; a bad ID makes no call', async () => {
    const forward = { ip: undefined, userAgent: undefined, requestId: REQUEST_ID };
    expect(await getLockState(SESSION, forward, 'x')).toEqual({ status: 'not_found' });
    expect(calls).toEqual([]);
    answers = [Response.json({ lock: null })];
    expect(await getLockState(SESSION, forward, CANDIDATE.toUpperCase())).toEqual({
      status: 'ok',
      value: { lock: null },
    });
    expect(calls[0]?.url).toBe(`${API}/admin/v1/candidate-locks/${CANDIDATE}`);
  });
});
