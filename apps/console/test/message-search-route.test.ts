// POST /messages/search (R1-114): the order of the checks (the session cookie, the size of the
// body, the form token, the values), the 1 call of the admin group with only the checked body, and
// the answer of each answer of the admin group. No log line has the search text or a message.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/messages/search/route.js';
import {
  contactFindTokenOf,
  messageSearchTokenOf,
  messageSearchTokenOk,
} from '../lib/form-token.server.js';

const API = 'http://api-internal.test:3101';
const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER = 'B'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const MOBILE = '9876500001';
const TEXT = 'Your application for Sub-Inspector is complete.';
const ANSWER = { kind: 'mobile', applicationFound: null, more: false, items: [{ text: TEXT }] };

let answers: Response[] = [];
let calls: { url: string; init: RequestInit }[] = [];
let printed: string[] = [];

beforeEach(() => {
  vi.stubEnv('ADMIN_API_URL', API);
  vi.stubEnv('TRUST_PROXY_HOPS', '1');
  answers = [];
  calls = [];
  printed = [];
  vi.stubGlobal('fetch', (url: URL | string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = answers.shift();
    return next === undefined ? Promise.reject(new TypeError('no answer')) : Promise.resolve(next);
  });
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((chunk) => {
      printed.push(String(chunk));
      return true;
    });
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function post(body: unknown, options: { cookie?: string | null; raw?: string } = {}) {
  const headers = new Headers({
    'content-type': 'application/json',
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
    origin: ORIGIN,
  });
  const cookie = options.cookie === undefined ? SESSION : options.cookie;
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  return POST(
    new NextRequest(`${ORIGIN}/messages/search`, {
      method: 'POST',
      headers,
      body: options.raw ?? JSON.stringify(body),
    }),
  );
}

const token = messageSearchTokenOf(SESSION);
const RIGHT = { token, kind: 'mobile', value: MOBILE };

describe('POST /messages/search', () => {
  it('TC-R1-114-32 checks the session, the size, the token and the values before the call', async () => {
    expect(messageSearchTokenOk(SESSION, token)).toBe(true);
    expect(messageSearchTokenOk(SESSION, messageSearchTokenOf(OTHER))).toBe(false);
    const refused: [string, Response, number, string][] = [
      ['no cookie', await post(RIGHT, { cookie: null }), 401, 'unauthorized'],
      ['a bad cookie', await post(RIGHT, { cookie: 'abc' }), 401, 'unauthorized'],
      ['too large', await post({ ...RIGHT, pad: 'x'.repeat(1024) }), 413, 'payload_too_large'],
      ['no JSON', await post(null, { raw: 'kind=mobile' }), 403, 'forbidden'],
      ['no token', await post({ kind: 'mobile', value: MOBILE }), 403, 'forbidden'],
      [
        'another session',
        await post({ ...RIGHT, token: messageSearchTokenOf(OTHER) }),
        403,
        'forbidden',
      ],
      [
        'the contact finder',
        await post({ ...RIGHT, token: contactFindTokenOf(SESSION) }),
        403,
        'forbidden',
      ],
      ['a bad kind', await post({ ...RIGHT, kind: 'name_dob' }), 400, 'bad_request'],
      ['a bad value', await post({ ...RIGHT, value: '98765' }), 400, 'bad_request'],
      ['a number', await post({ ...RIGHT, value: 9876500001 }), 400, 'bad_request'],
    ];
    for (const [name, res, status, error] of refused) {
      expect(res.status, name).toBe(status);
      expect(await res.json(), name).toEqual({ error });
      expect(res.headers.get('cache-control'), name).toBe('no-store');
    }
    expect(calls).toEqual([]);

    answers.push(Response.json(ANSWER));
    const done = await post({ ...RIGHT, value: '+91 98765-00001', extra: 'x' });
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual(ANSWER);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${API}/admin/v1/messages/search`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(calls[0]?.init.body as string)).toStrictEqual({
      kind: 'mobile',
      value: MOBILE,
    });
    const sent = new Headers(calls[0]?.init.headers);
    expect(sent.get('origin')).toBe(ORIGIN);
    expect(sent.get('user-agent')).toBe('prb-test/1.0');
    expect(sent.get('x-forwarded-for')).toBe('203.0.113.7');
  });

  it('TC-R1-114-33 each answer of the admin group gives its answer, with no message in a refusal or a log line', async () => {
    const leak = { items: [{ text: TEXT }] };
    const cases: [string, Response | null, number, Record<string, unknown>][] = [
      ['200', Response.json(ANSWER), 200, ANSWER],
      [
        '400',
        Response.json({ error: 'bad_request', ...leak }, { status: 400 }),
        400,
        { error: 'bad_request' },
      ],
      [
        '401',
        Response.json({ error: 'unauthorized', ...leak }, { status: 401 }),
        401,
        { error: 'unauthorized' },
      ],
      ['403', Response.json({ error: TEXT }, { status: 403 }), 403, { error: 'forbidden' }],
      [
        '500',
        Response.json({ error: 'internal_error', ...leak }, { status: 500 }),
        502,
        { error: 'unavailable', requestId: REQUEST_ID },
      ],
      [
        'no items',
        Response.json({ kind: 'mobile', text: TEXT }),
        502,
        { error: 'unavailable', requestId: REQUEST_ID },
      ],
      ['not JSON', new Response(TEXT), 502, { error: 'unavailable', requestId: REQUEST_ID }],
      ['nothing', null, 502, { error: 'unavailable', requestId: REQUEST_ID }],
    ];
    for (const [name, given, status, body] of cases) {
      if (given !== null) answers.push(given);
      const res = await post(RIGHT);
      expect(res.status, name).toBe(status);
      expect(await res.json(), name).toEqual(body);
      expect(res.headers.get('cache-control'), name).toBe('no-store');
    }
    expect(calls).toHaveLength(cases.length);
    expect(printed.join('\n')).not.toContain(MOBILE);
    expect(printed.join('\n')).not.toContain(TEXT);
  });
});
