// The browser calls of the console to the admin group (lib/admin-api.client.ts), with a stub of
// fetch: the path, the method, the body and the result of each answer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changePassword,
  loadMe,
  loadStatistics,
  secondFactor,
  signIn,
  signOut,
  startEnrolment,
  verifyEnrolment,
} from '../lib/admin-api.client';

interface Sent {
  url: string;
  init: RequestInit;
}

// A fetch stub that gives the answer and keeps each call.
function stubFetch(answer: () => Response | Promise<Response>): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      sent.push({ url, init });
      return Promise.resolve(answer());
    }),
  );
  return sent;
}

// The JSON text of the body of a call.
function bodyText(call: Sent | undefined): string {
  const body = call?.init.body;
  return typeof body === 'string' ? body : '';
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const ME = {
  id: '6f1c2b9e-5d3a-4c1e-9a7b-1d2e3f4a5b6c',
  email: 'pa1@prb.example.test',
  name: 'ANITA ROY',
  role: 'prb_admin',
  passwordMustChange: false,
  permissions: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('admin-api.client (sign-in calls)', () => {
  it('TC-R1-24-12 (client) a recovery code goes as recoveryCode', async () => {
    const sent = stubFetch(() => new Response(null, { status: 204 }));
    expect(await secondFactor({ recoveryCode: 'abcdefghjkmn' })).toEqual({
      status: 'ok',
      value: undefined,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/admin/v1/session/second-factor');
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.body).toBe('{"recoveryCode":"abcdefghjkmn"}');
    expect(JSON.parse(bodyText(sent[0]))).not.toHaveProperty('code');
  });

  it('TC-R1-24-06 (client) the password goes as typed', async () => {
    const password = ` a b ${Array.from({ length: 250 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('')} `;
    expect(Array.from(password)).toHaveLength(256);
    const sent = stubFetch(() => json(200, { next: 'totp' }));
    const result = await signIn({ email: 'pa1@prb.example.test', password });
    expect(result).toEqual({ status: 'ok', value: { next: 'totp' } });
    expect(sent[0]?.url).toBe('/admin/v1/session');
    const body = JSON.parse(bodyText(sent[0])) as { email: string; password: string };
    expect(body).toEqual({ email: 'pa1@prb.example.test', password });
  });

  it('TC-R1-24-07 (client) a 429, an empty 502 and a network error', async () => {
    stubFetch(() =>
      json(429, { error: 'too_many_requests', retryAfterSeconds: 61, requestId: 'r' }),
    );
    expect(await signIn({ email: 'a@b.test', password: 'x' })).toEqual({
      status: 'error',
      http: 429,
      code: 'too_many_requests',
      retryAfterSeconds: 61,
    });

    // R1-07 gives the wait in the header Retry-After.
    stubFetch(() => json(429, { error: 'too_many_requests' }, { 'retry-after': '125' }));
    expect(await signIn({ email: 'a@b.test', password: 'x' })).toEqual({
      status: 'error',
      http: 429,
      code: 'too_many_requests',
      retryAfterSeconds: 125,
    });

    stubFetch(() => new Response(null, { status: 502 }));
    expect(await signIn({ email: 'a@b.test', password: 'x' })).toEqual({
      status: 'error',
      http: 502,
      code: undefined,
      retryAfterSeconds: undefined,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    expect(await signIn({ email: 'a@b.test', password: 'x' })).toEqual({ status: 'failed' });
  });

  it('TC-R1-24-07 (client) an answer of the wrong form is an error, not a throw', async () => {
    stubFetch(() => json(200, { next: 'other' }));
    expect(await signIn({ email: 'a@b.test', password: 'x' })).toEqual({
      status: 'error',
      http: 200,
      code: undefined,
      retryAfterSeconds: undefined,
    });
    stubFetch(() => new Response('not json', { status: 200 }));
    expect((await startEnrolment()).status).toBe('error');
    stubFetch(() => json(200, { recoveryCodes: [1, 2] }));
    expect((await verifyEnrolment('123456')).status).toBe('error');
    stubFetch(() => json(200, { id: 1 }));
    expect((await loadMe()).status).toBe('error');
    stubFetch(() => json(401, ['x']));
    expect(await loadMe()).toEqual({
      status: 'error',
      http: 401,
      code: undefined,
      retryAfterSeconds: undefined,
    });
  });

  it('TC-R1-24-04 (client) no call has a token in its URL', async () => {
    const answers: Response[] = [
      json(200, { next: 'enrol' }),
      new Response(null, { status: 204 }),
      json(200, { secret: 'A'.repeat(32), otpauthUri: 'otpauth://totp/x?secret=A' }),
      json(200, { recoveryCodes: ['ABCD-EFGH-JKMN'] }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      json(200, ME),
    ];
    const sent = stubFetch(() => answers.shift() ?? new Response(null, { status: 500 }));
    expect(await signIn({ email: 'a@b.test', password: 'x' })).toEqual({
      status: 'ok',
      value: { next: 'enrol' },
    });
    expect(await secondFactor({ code: '123456' })).toEqual({ status: 'ok', value: undefined });
    expect(await startEnrolment()).toEqual({
      status: 'ok',
      value: { secret: 'A'.repeat(32), otpauthUri: 'otpauth://totp/x?secret=A' },
    });
    expect(await verifyEnrolment('123456')).toEqual({
      status: 'ok',
      value: { recoveryCodes: ['ABCD-EFGH-JKMN'] },
    });
    expect(await changePassword({ currentPassword: 'a', newPassword: 'b' })).toEqual({
      status: 'ok',
      value: undefined,
    });
    expect(await signOut()).toEqual({ status: 'ok', value: undefined });
    expect(await loadMe()).toEqual({ status: 'ok', value: ME });

    expect(sent.map((call) => `${String(call.init.method)} ${call.url}`)).toEqual([
      'POST /admin/v1/session',
      'POST /admin/v1/session/second-factor',
      'POST /admin/v1/session/enrol',
      'POST /admin/v1/session/enrol/verify',
      'PUT /admin/v1/me/password',
      'DELETE /admin/v1/session',
      'GET /admin/v1/me',
    ]);
    for (const call of sent) {
      expect(call.url).not.toContain('?');
      expect(call.init.credentials).toBe('same-origin');
      expect(call.init.cache).toBe('no-store');
      const headers = new Headers(call.init.headers);
      expect(headers.get('content-type')).toBe(
        call.init.body === undefined ? null : 'application/json',
      );
    }
    expect(sent[3]?.init.body).toBe('{"code":"123456"}');
    expect(sent[4]?.init.body).toBe('{"currentPassword":"a","newPassword":"b"}');
  });
});

describe('admin-api.client (dashboard calls)', () => {
  it('TC-R1-24-64 (client) only the automatic refresh sends X-Prb-Background: 1', async () => {
    const sent = stubFetch(() => json(200, { driveCode: 'kpsi26' }));
    await loadStatistics('kpsi26', { background: true });
    await loadStatistics('kpsi26', { background: false });
    expect(sent.map((call) => call.url)).toEqual([
      '/admin/v1/dashboard/drives/kpsi26/statistics',
      '/admin/v1/dashboard/drives/kpsi26/statistics',
    ]);
    expect(new Headers(sent[0]?.init.headers).get('x-prb-background')).toBe('1');
    expect(new Headers(sent[1]?.init.headers).has('x-prb-background')).toBe(false);
    for (const call of sent) {
      expect(call.init.method ?? 'GET').toBe('GET');
      expect(call.init.credentials).toBe('same-origin');
      expect(call.init.cache).toBe('no-store');
    }
  });

  it('TC-R1-24-51 (client) the URL has no query and the drive code is encoded', async () => {
    const sent = stubFetch(() => json(404, { error: 'drive_not_found' }));
    expect(await loadStatistics('a/b', { background: false })).toEqual({
      status: 'error',
      http: 404,
      code: 'drive_not_found',
      retryAfterSeconds: undefined,
    });
    expect(sent[0]?.url).toBe('/admin/v1/dashboard/drives/a%2Fb/statistics');
    expect(sent[0]?.url).not.toContain('?');
  });

  it('TC-R1-24-62 (client) the statistics of the answer, and an answer of the wrong form', async () => {
    const body = {
      driveCode: 'kpsi26',
      calculatedAt: '2026-12-08T09:59:30.000Z',
      applications: 165,
      byStage: [{ value: 'application', count: 165 }],
      byState: [],
      byCategory: [],
      byGender: [],
      byDistrict: [],
      byPost: [{ value: null, count: 165 }],
    };
    stubFetch(() => json(200, body));
    expect(await loadStatistics('kpsi26', { background: false })).toEqual({
      status: 'ok',
      value: body,
    });
    stubFetch(() => json(200, { ...body, applications: '165' }));
    expect((await loadStatistics('kpsi26', { background: false })).status).toBe('error');
    stubFetch(() => json(200, { ...body, byPost: [{ value: 1, count: 1 }] }));
    expect((await loadStatistics('kpsi26', { background: false })).status).toBe('error');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    expect(await loadStatistics('kpsi26', { background: true })).toEqual({ status: 'failed' });
  });
});
