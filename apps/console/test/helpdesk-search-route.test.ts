// POST /helpdesk/search (R1-25 Task 10, planner decision P11): the order of the checks (the
// session cookie, the body and the form token, the search values), the call of the admin group with
// only the checked body, and the JSON answer of each answer of the admin group. searchHelpdesk is a
// spy: no network.
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { helpdeskTokenOf, helpdeskTokenOk } from '../lib/form-token.server.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  searchHelpdesk: vi.fn(),
}));

const { searchHelpdesk } = await import('../lib/admin-api.server.js');
const { POST } = await import('../app/helpdesk/search/route.js');
const searchMock = vi.mocked(searchHelpdesk);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: REQUEST_ID,
  origin: ORIGIN,
};
const MOBILE = '9876543210';
const ITEM = {
  candidateId: '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4',
  registrationNo: 'WBPRB26R0000001',
  name: 'ANANYA MONDAL',
  dateOfBirth: '2003-08-14',
  mobile: '98XXXXX210',
  email: 'an***@example.com',
  applications: 2,
  lastActivityAt: '2026-12-16T08:00:00.000Z',
};

function post(
  body: unknown,
  options: { cookie?: string | null; raw?: string; origin?: string | null } = {},
): Promise<Response> {
  const headers = new Headers({
    'content-type': 'application/json',
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) headers.set('origin', origin);
  const cookie = options.cookie === undefined ? SESSION : options.cookie;
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const request = new NextRequest(`${ORIGIN}/helpdesk/search`, {
    method: 'POST',
    headers,
    body: options.raw ?? JSON.stringify(body),
  });
  return POST(request);
}

const token = (session = SESSION): string => helpdeskTokenOf(session);

async function json(answer: Response): Promise<unknown> {
  return (await answer.json()) as unknown;
}

describe('POST /helpdesk/search', () => {
  beforeEach(() => {
    searchMock.mockReset();
  });

  it('TC-R1-25-60 (unit) the token is the HMAC of the session and is checked before the values and the call', async () => {
    // The token of P15.
    expect(token()).toBe(
      createHmac('sha256', SESSION).update('helpdesk-search').digest('base64url'),
    );
    expect(helpdeskTokenOk(SESSION, token())).toBe(true);
    expect(helpdeskTokenOk(SESSION, token(OTHER_SESSION))).toBe(false);
    expect(helpdeskTokenOk(SESSION, undefined)).toBe(false);
    expect(helpdeskTokenOk(SESSION, 42)).toBe(false);

    // No valid session cookie: 401 before each other check (also with no token and a bad value).
    for (const cookie of [null, 'abc']) {
      const answer = await post({ kind: 'mobile', value: 'x' }, { cookie });
      expect(answer.status, String(cookie)).toBe(401);
      expect(await json(answer)).toEqual({ error: 'unauthorized' });
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }

    // (b) no token, (c) the token of another session, (d) a changed token, and a body that is not
    // a JSON object: 403 before the check of the values (the values here are not valid).
    const changed = `${token().slice(0, -1)}${token().endsWith('A') ? 'B' : 'A'}`;
    const refused = [
      await post({ kind: 'mobile', value: '98765' }),
      await post({ token: token(OTHER_SESSION), kind: 'mobile', value: '98765' }),
      await post({ token: changed, kind: 'mobile', value: '98765' }),
      await post(null, { raw: 'not json' }),
      await post(null, { raw: JSON.stringify([token(), 'mobile', MOBILE]) }),
      await post(null, { raw: JSON.stringify(token()) }),
    ];
    for (const answer of refused) {
      expect(answer.status).toBe(403);
      expect(await json(answer)).toEqual({ error: 'forbidden' });
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }

    // A valid token with values that validateSearch refuses: 400 and no call.
    for (const body of [
      { kind: 'mobile', value: '98765' },
      { kind: 'name_dob', value: 'ANANYA MONDAL' },
      { kind: 'aadhaar', value: '234567890124' },
      { kind: 'mobile', value: 9876543210 },
    ]) {
      const answer = await post({ token: token(), ...body });
      expect(answer.status, JSON.stringify(body)).toBe(400);
      expect(await json(answer)).toEqual({ error: 'bad_request' });
    }
    expect(searchMock).not.toHaveBeenCalled();

    // (a) a valid form: 1 call with only the checked body, and the body of the admin group.
    const body = { kind: 'mobile', items: [ITEM], more: false };
    searchMock.mockResolvedValueOnce({ status: 200, body });
    const done = await post({
      token: token(),
      kind: 'mobile',
      value: '98765 43210',
      dateOfBirth: '2003-08-14',
      extra: 'x',
    });
    expect(done.status).toBe(200);
    expect(done.headers.get('cache-control')).toBe('no-store');
    expect(await json(done)).toEqual(body);
    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(searchMock).toHaveBeenCalledWith(SESSION, FORWARD, { kind: 'mobile', value: MOBILE });

    // name_dob sends the date of birth; no Origin of the browser: none goes to the admin group.
    searchMock.mockResolvedValueOnce({
      status: 200,
      body: { kind: 'name_dob', items: [], more: false },
    });
    await post(
      { token: token(), kind: 'name_dob', value: ' রহিম শেখ ', dateOfBirth: '1998-05-02' },
      { origin: null },
    );
    expect(searchMock).toHaveBeenLastCalledWith(
      SESSION,
      { ...FORWARD, origin: null },
      { kind: 'name_dob', value: 'রহিম শেখ', dateOfBirth: '1998-05-02' },
    );
  });

  it('TC-R1-25-60 (unit) each answer of the admin group gives its JSON answer with no detail', async () => {
    const cases: [
      { status: number; body: unknown } | { network: true },
      number,
      Record<string, unknown>,
    ][] = [
      [{ status: 401, body: { error: 'unauthorized' } }, 401, { error: 'unauthorized' }],
      [{ status: 403, body: { error: 'forbidden' } }, 403, { error: 'forbidden' }],
      [
        { status: 403, body: { error: 'password_change_required' } },
        403,
        { error: 'password_change_required' },
      ],
      [
        { status: 400, body: { error: 'bad_request', requestId: 'x' } },
        400,
        { error: 'bad_request' },
      ],
      [{ status: 401, body: null }, 401, { error: 'unauthorized' }],
      [{ status: 403, body: { error: 'select * from x' } }, 403, { error: 'forbidden' }],
      [
        { status: 413, body: { error: 'payload_too_large' } },
        502,
        { error: 'unavailable', requestId: REQUEST_ID },
      ],
      [
        { status: 500, body: { error: 'internal_error' } },
        502,
        { error: 'unavailable', requestId: REQUEST_ID },
      ],
      [{ status: 503, body: null }, 502, { error: 'unavailable', requestId: REQUEST_ID }],
      [{ status: 200, body: null }, 502, { error: 'unavailable', requestId: REQUEST_ID }],
      [{ network: true }, 502, { error: 'unavailable', requestId: REQUEST_ID }],
    ];
    for (const [result, status, expected] of cases) {
      searchMock.mockResolvedValueOnce(result);
      const answer = await post({ token: token(), kind: 'mobile', value: MOBILE });
      const label = JSON.stringify(result);
      expect(answer.status, label).toBe(status);
      expect(answer.headers.get('cache-control'), label).toBe('no-store');
      expect(await json(answer), label).toEqual(expected);
    }
    expect(searchMock).toHaveBeenCalledTimes(cases.length);
  });

  it('TC-R1-25-60 (unit) a body over 1024 bytes gets 413 before it is parsed, after the cookie', async () => {
    searchMock.mockResolvedValue({ status: 200, body: { kind: 'mobile', items: [], more: false } });
    // A valid form padded to exactly n bytes (UTF-8) with an extra member.
    const padded = (n: number, unit = 'x'): string => {
      const base = { token: token(), kind: 'mobile', value: MOBILE, pad: '' };
      const empty = Buffer.byteLength(JSON.stringify(base));
      const units = Math.floor((n - empty) / Buffer.byteLength(unit));
      const text = JSON.stringify({ ...base, pad: unit.repeat(units) });
      return text + ' '.repeat(n - Buffer.byteLength(text));
    };
    expect(Buffer.byteLength(padded(1024))).toBe(1024);
    expect(Buffer.byteLength(padded(1025))).toBe(1025);

    // 1024 bytes: the limit itself is allowed.
    const allowed = await post(null, { raw: padded(1024) });
    expect(allowed.status).toBe(200);
    expect(searchMock).toHaveBeenCalledTimes(1);

    // Over the limit: 413, also when the text has fewer than 1024 characters (the bytes count),
    // and also when the body is not JSON.
    for (const [label, raw] of [
      ['1025 bytes', padded(1025)],
      ['Bengali text', padded(1100, 'অ')],
      ['not JSON', '{'.repeat(2000)],
    ] as const) {
      const answer = await post(null, { raw });
      expect(answer.status, label).toBe(413);
      expect(await json(answer), label).toEqual({ error: 'payload_too_large' });
      expect(answer.headers.get('cache-control'), label).toBe('no-store');
    }
    expect('অ'.repeat(400).length).toBeLessThan(1024);
    expect(searchMock).toHaveBeenCalledTimes(1);

    // No session cookie: 401 comes first.
    const noCookie = await post(null, { raw: padded(1025), cookie: null });
    expect(noCookie.status).toBe(401);
    expect(searchMock).toHaveBeenCalledTimes(1);
  });
});
