// The calls and the route handlers of the contact change pages (R1-105 Task 15): each handler
// checks the path, the session cookie, the size of the body and the form token before a call; the
// call has only the checked values; the answer has a closed code; no log line has a value. The
// admin group is a fetch stub.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  contactFindTokenOf,
  contactReviewTokenOf,
  contactReviewTokenOk,
  contactTokenOf,
  contactTokenOk,
} from '../lib/form-token.server.js';
import { POST as createPost } from '../app/contact-changes/candidates/[candidateId]/act/route.js';
import { POST as renewPost } from '../app/contact-changes/candidates/[candidateId]/renew/route.js';
import { POST as findPost } from '../app/contact-changes/find/route.js';
import { POST as cancelPost } from '../app/contact-changes/requests/[id]/act/route.js';
import { POST as reviewRenewPost } from '../app/contact-changes/requests/[id]/renew/route.js';
import { getContactCandidate, getContactRequests } from '../lib/contact-api.server.js';

const API = 'http://api-internal.test:3101';
const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER = 'B'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const CANDIDATE = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const OLD = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';
const FORWARD = { ip: undefined, userAgent: 'prb-test/1.0', requestId: REQUEST_ID };
const FORM = {
  lost: 'mobile',
  newMobile: '98765 11111',
  newEmail: '',
  proofKind: 'madhyamik_admit',
  proofReference: 'WB-REF-77812',
  reason: 'Phone lost, ticket 4411',
};
const SENT = {
  candidateId: CANDIDATE,
  lost: 'mobile',
  newMobile: '9876511111',
  proofKind: 'madhyamik_admit',
  proofReference: 'WB-REF-77812',
  reason: 'Phone lost, ticket 4411',
};
const CREATED = {
  id: OLD,
  state: 'waiting',
  completableFrom: '2026-12-28T06:30:00.000Z',
  expiresAt: '2026-12-31T06:30:00.000Z',
};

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
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
    origin: ORIGIN,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return new NextRequest(`${ORIGIN}/contact-changes/x`, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const create = (body: unknown, cookie?: string | null, candidateId = CANDIDATE) =>
  createPost(request(body, cookie), { params: Promise.resolve({ candidateId }) });
const renew = (body: unknown) =>
  renewPost(request(body), { params: Promise.resolve({ candidateId: CANDIDATE }) });
const cancel = (body: unknown, id = OLD) =>
  cancelPost(request(body), { params: Promise.resolve({ id }) });

function sentBody(index = 0): unknown {
  return JSON.parse(calls[index]?.init.body as string) as unknown;
}

async function read(answer: Response): Promise<{ status: number; body: unknown }> {
  expect(answer.headers.get('cache-control')).toBe('no-store');
  expect(answer.headers.get('location')).toBeNull();
  return { status: answer.status, body: (await answer.json()) as unknown };
}

describe('the form tokens of the contact change', () => {
  it('TC-R1-105-80 (token) a token is bound to the session, the use and the ID', () => {
    const token = contactTokenOf(SESSION, CANDIDATE);
    expect(contactTokenOk(SESSION, CANDIDATE.toUpperCase(), token)).toBe(true);
    expect(contactTokenOk(OTHER, CANDIDATE, token)).toBe(false);
    expect(contactTokenOk(SESSION, OLD, token)).toBe(false);
    expect(contactTokenOk(SESSION, CANDIDATE, undefined)).toBe(false);
    expect(contactReviewTokenOk(SESSION, CANDIDATE, token)).toBe(false);
    expect(contactReviewTokenOk(SESSION, OLD, contactReviewTokenOf(SESSION, OLD))).toBe(true);
  });
});

describe('POST act: the create', () => {
  const token = contactTokenOf(SESSION, CANDIDATE);

  it('TC-R1-105-80 (route) sends 1 call with only the checked values', async () => {
    answers = [Response.json(CREATED, { status: 201 })];
    const done = await read(await create({ token, ...FORM, newEmail: 'x@y.test', extra: 'x' }));
    expect(done).toEqual({
      status: 200,
      body: {
        kind: 'created',
        completableFrom: CREATED.completableFrom,
        expiresAt: CREATED.expiresAt,
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${API}/admin/v1/contact-requests`);
    expect(sentBody()).toEqual(SENT);
    const headers = new Headers(calls[0]?.init.headers);
    expect(headers.get('origin')).toBe(ORIGIN);
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
  });

  it('TC-R1-105-80 (checks) no call without a session, a right token, a right path and a small body', async () => {
    expect((await create({ token, ...FORM }, null)).status).toBe(401);
    expect((await create({ ...FORM })).status).toBe(403);
    expect((await create({ token: contactTokenOf(OTHER, CANDIDATE), ...FORM })).status).toBe(403);
    expect((await create('not json')).status).toBe(403);
    expect((await create({ token, ...FORM }, SESSION, 'x')).status).toBe(404);
    expect((await create({ token, ...FORM, pad: 'x'.repeat(20_000) })).status).toBe(413);
    expect(await read(await create({ token, ...FORM, reason: '' }))).toEqual({
      status: 400,
      body: { kind: 'error', code: 'bad_request' },
    });
    expect(calls).toEqual([]);
  });

  it('TC-R1-105-81 (route) the refusals of the admin group give a closed code', async () => {
    answers = [
      Response.json({ error: 'second_factor_required', requestId: 'r' }, { status: 403 }),
      Response.json({ error: 'account_exists', field: 'mobile', requestId: 'r' }, { status: 409 }),
      Response.json(
        { error: 'daily_limit_reached', requestId: 'r' },
        { status: 429, headers: { 'retry-after': '61' } },
      ),
    ];
    expect((await read(await create({ token, ...FORM }))).body).toEqual({ kind: 'renew' });
    expect((await read(await create({ token, ...FORM }))).body).toEqual({
      kind: 'error',
      code: 'account_exists',
      field: 'mobile',
    });
    expect((await read(await create({ token, ...FORM }))).body).toEqual({
      kind: 'error',
      code: 'daily_limit_reached',
      retryAfterSeconds: 61,
    });
    // No answer of the admin group: the request ID, and no detail.
    expect((await read(await create({ token, ...FORM }))).body).toEqual({
      kind: 'error',
      code: 'unavailable',
      requestId: REQUEST_ID,
    });
  });

  it('TC-R1-105-81 (replace) request_open gives the open request; the second post sends replaces', async () => {
    const open = {
      id: OLD,
      lost: 'mobile',
      state: 'waiting',
      endReason: null,
      requestedAt: '2026-12-28T06:30:00.000Z',
      completableFrom: '2026-12-28T06:30:00.000Z',
      expiresAt: '2026-12-31T06:30:00.000Z',
      endedAt: null,
      requestedByName: 'ANITA ROY',
    };
    answers = [
      Response.json({ error: 'request_open', requestId: 'r' }, { status: 409 }),
      Response.json({ requests: [{ ...open, id: CANDIDATE, state: 'refused' }, open] }),
      Response.json(CREATED, { status: 201 }),
    ];
    expect((await read(await create({ token, ...FORM }))).body).toEqual({
      kind: 'open',
      open: {
        id: OLD,
        lost: 'mobile',
        requestedAt: open.requestedAt,
        expiresAt: open.expiresAt,
        requestedByName: 'ANITA ROY',
      },
    });
    expect(calls[1]?.url).toBe(`${API}/admin/v1/contact-requests/candidates/${CANDIDATE}`);
    expect((await create({ token, ...FORM, replaces: OLD })).status).toBe(200);
    expect(sentBody(2)).toEqual({ ...SENT, replaces: OLD });
    expect((await create({ token, ...FORM, replaces: 'x' })).status).toBe(400);
    expect(calls).toHaveLength(3);
  });
});

describe('the renew, the finder and the cancel', () => {
  it('TC-R1-105-81 (renew route) sends only the code; a wrong code is not an ended session', async () => {
    const token = contactTokenOf(SESSION, CANDIDATE);
    answers = [
      new Response(null, { status: 204 }),
      Response.json({ error: 'second_factor_invalid', requestId: 'r' }, { status: 401 }),
      Response.json({ error: 'unauthorized', requestId: 'r' }, { status: 401 }),
    ];
    expect((await read(await renew({ token, code: '123 456' }))).body).toEqual({ kind: 'renewed' });
    expect(calls[0]?.url).toBe(`${API}/admin/v1/session/second-factor/renew`);
    expect(sentBody()).toEqual({ code: '123456' });
    expect((await read(await renew({ token, code: '123456' }))).body).toEqual({
      kind: 'error',
      code: 'second_factor_invalid',
    });
    expect((await read(await renew({ token, code: '123456' }))).body).toEqual({ kind: 'ended' });
    expect((await renew({ token, code: '12' })).status).toBe(400);
    expect((await renew({ token: 'x', code: '123456' })).status).toBe(403);
    expect(calls).toHaveLength(3);
  });

  it('TC-R1-105-80 (find route) sends the checked search with its own token', async () => {
    const token = contactFindTokenOf(SESSION);
    answers = [Response.json({ items: [], more: false })];
    const body = { token, kind: 'mobile', value: '98765 00001', dateOfBirth: '' };
    expect((await read(await findPost(request(body)))).body).toEqual({
      kind: 'found',
      items: [],
      more: false,
    });
    expect(calls[0]?.url).toBe(`${API}/admin/v1/contact-requests/find`);
    expect(sentBody()).toEqual({ kind: 'mobile', value: '9876500001' });
    const wrong = { ...body, token: contactTokenOf(SESSION, CANDIDATE) };
    expect((await findPost(request(wrong))).status).toBe(403);
    expect((await findPost(request({ ...body, kind: 'application_no' }))).status).toBe(400);
    expect(calls).toHaveLength(1);
  });

  it('TC-R1-105-84 (cancel route) needs the review token, a reason and the confirmation', async () => {
    const token = contactReviewTokenOf(SESSION, OLD);
    answers = [
      new Response(null, { status: 204 }),
      Response.json({ error: 'request_not_open', requestId: 'r' }, { status: 409 }),
      new Response(null, { status: 204 }),
    ];
    const body = { token, reason: ' Wrong candidate ', confirm: 'yes' };
    expect((await read(await cancel(body))).body).toEqual({ kind: 'cancelled' });
    expect(calls[0]?.url).toBe(`${API}/admin/v1/contact-requests/${OLD}/cancel`);
    expect(sentBody()).toEqual({ reason: 'Wrong candidate' });
    expect((await read(await cancel(body))).body).toEqual({
      kind: 'error',
      code: 'request_not_open',
    });
    expect((await cancel({ ...body, reason: '' })).status).toBe(400);
    expect((await cancel({ ...body, confirm: '' })).status).toBe(400);
    expect((await cancel({ ...body, token: contactTokenOf(SESSION, OLD) })).status).toBe(403);
    expect((await cancel(body, 'x')).status).toBe(404);
    expect(calls).toHaveLength(2);
    const renewed = await reviewRenewPost(request({ token, code: '123456' }), {
      params: Promise.resolve({ id: OLD }),
    });
    expect((await read(renewed)).body).toEqual({ kind: 'renewed' });
  });

  it('TC-R1-105-84 (reads) the list and the candidate: the query is not in a log line', async () => {
    const cursor = `abc.${'0'.repeat(16)}`;
    answers = [
      Response.json({ items: [], nextCursor: null }),
      Response.json({ error: 'bad_request' }, { status: 400 }),
      new Response(null, { status: 500 }),
    ];
    expect(await getContactRequests(SESSION, FORWARD, false, cursor)).toEqual({
      status: 'ok',
      value: { items: [], nextCursor: null },
    });
    expect(calls[0]?.url).toBe(`${API}/admin/v1/contact-requests?state=open&cursor=${cursor}`);
    expect(await getContactRequests(SESSION, FORWARD, true, null)).toEqual({
      status: 'bad_request',
    });
    expect(calls[1]?.url).toBe(`${API}/admin/v1/contact-requests`);
    expect(await getContactRequests(SESSION, FORWARD, true, cursor)).toEqual({
      status: 'unavailable',
    });
    expect(await getContactCandidate(SESSION, FORWARD, 'x')).toEqual({ status: 'not_found' });
    expect(calls).toHaveLength(3);
    expect(String(stdout.mock.calls[0]?.[0])).not.toContain('cursor');
  });

  it('TC-R1-105-63 (console unit) no log line of a failed call has a value of the form', async () => {
    const token = contactTokenOf(SESSION, CANDIDATE);
    await create({ token, ...FORM });
    await renew({ token, code: '123456' });
    await findPost(
      request({ token: contactFindTokenOf(SESSION), kind: 'mobile', value: '9876500001' }),
    );
    const log = stdout.mock.calls.map(([line]) => String(line)).join('');
    expect(stdout).toHaveBeenCalledTimes(3);
    for (const secret of [
      '9876511111',
      '98765 11111',
      'WB-REF',
      'Phone lost',
      '123456',
      '9876500001',
    ])
      expect(log).not.toContain(secret);
    expect(log).not.toContain(SESSION);
  });
});
