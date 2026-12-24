// The browser calls of the console to the admin group (lib/admin-api.client.ts), with a stub of
// fetch: the path, the method, the body and the result of each answer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changePassword,
  completePasswordReset,
  createStaff,
  extendSession,
  loadMe,
  loadStatistics,
  readSession,
  requestPasswordReset,
  secondFactor,
  signIn,
  signOut,
  startEnrolment,
  verifyEnrolment,
  verifyPasswordReset,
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

// The header names of a call, in lower case.
function headerOf(call: Sent | undefined, name: string): string | null {
  return new Headers(call?.init.headers).get(name);
}

describe('admin-api.client (session end, R1-52)', () => {
  it('TC-R1-52-04 extendSession is a POST with an empty JSON body and no background header', async () => {
    const sent = stubFetch(() => json(200, { expiresInSeconds: 900, endsBy: 'idle' }));
    expect(await extendSession()).toEqual({
      status: 'ok',
      value: { expiresInSeconds: 900, endsBy: 'idle' },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/admin/v1/session/extend');
    expect(sent[0]?.init.method).toBe('POST');
    expect(headerOf(sent[0], 'content-type')).toBe('application/json');
    expect(sent[0]?.init.body).toBe('{}');
    expect(sent[0]?.init.credentials).toBe('same-origin');
    expect(headerOf(sent[0], 'x-prb-background')).toBeNull();
  });

  it('TC-R1-52-04 readSession in the background is a GET with X-Prb-Background: 1', async () => {
    const sent = stubFetch(() => json(200, { expiresInSeconds: 120, endsBy: 'absolute' }));
    expect(await readSession({ background: true })).toEqual({
      status: 'ok',
      value: { expiresInSeconds: 120, endsBy: 'absolute' },
    });
    expect(sent[0]?.url).toBe('/admin/v1/session');
    expect(sent[0]?.init.method).toBe('GET');
    expect(sent[0]?.init.body).toBeUndefined();
    expect(headerOf(sent[0], 'x-prb-background')).toBe('1');
    await readSession({ background: false });
    expect(headerOf(sent[1], 'x-prb-background')).toBeNull();
  });

  it('TC-R1-52-04 401 gives unauthorized; a bad body is not a success', async () => {
    stubFetch(() => json(401, { error: 'unauthorized', requestId: 'r1' }));
    for (const result of [await extendSession(), await readSession({ background: true })]) {
      expect(result).toEqual({
        status: 'error',
        http: 401,
        code: 'unauthorized',
        retryAfterSeconds: undefined,
      });
    }
    stubFetch(() => json(200, { expiresInSeconds: 900, endsBy: 'later' }));
    expect((await readSession({ background: true })).status).toBe('error');
    stubFetch(() => json(200, { expiresInSeconds: '900', endsBy: 'idle' }));
    expect((await extendSession()).status).toBe('error');
  });
});

describe('admin-api.client (password reset, R1-45)', () => {
  const EMAIL = 'pa1@prb.example.test';
  const TOKEN = 'fake-reset-token-aaaaaaaaaaaaaaaaaaaaaaaaaa';

  it('TC-R1-45-04 (client) the request sends the e-mail in the body of POST .../otp', async () => {
    const sent = stubFetch(() =>
      json(202, { status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 }),
    );
    expect(await requestPasswordReset(EMAIL)).toEqual({ status: 'ok', value: undefined });
    expect(sent[0]?.url).toBe('/admin/v1/password-reset/otp');
    expect(sent[0]?.init.method).toBe('POST');
    expect(sent[0]?.init.body).toBe('{"email":"pa1@prb.example.test"}');
    expect(headerOf(sent[0], 'content-type')).toBe('application/json');
  });

  it('TC-R1-45-04 (client) the verify gives the token; the complete sends the 3 values', async () => {
    let sent = stubFetch(() => json(200, { verified: true, verificationToken: TOKEN }));
    expect(await verifyPasswordReset(EMAIL, '123456')).toEqual({
      status: 'ok',
      value: { verificationToken: TOKEN },
    });
    expect(sent[0]?.url).toBe('/admin/v1/password-reset/verify');
    expect(sent[0]?.init.method).toBe('POST');
    expect(JSON.parse(bodyText(sent[0]))).toEqual({ email: EMAIL, code: '123456' });

    sent = stubFetch(() => new Response(null, { status: 204 }));
    expect(await completePasswordReset(EMAIL, TOKEN, 'fake-New-password-2026')).toEqual({
      status: 'ok',
      value: undefined,
    });
    expect(sent[0]?.url).toBe('/admin/v1/password-reset/complete');
    expect(sent[0]?.init.method).toBe('POST');
    expect(JSON.parse(bodyText(sent[0]))).toEqual({
      email: EMAIL,
      verificationToken: TOKEN,
      newPassword: 'fake-New-password-2026',
    });
  });

  it('TC-R1-45-04 (client) the error answers keep the code and the wait', async () => {
    stubFetch(() => json(422, { error: 'otp_invalid', requestId: 'r1' }));
    expect(await verifyPasswordReset(EMAIL, '123456')).toEqual({
      status: 'error',
      http: 422,
      code: 'otp_invalid',
      retryAfterSeconds: undefined,
    });
    stubFetch(() =>
      json(429, { error: 'too_many_requests', requestId: 'r2' }, { 'retry-after': '59' }),
    );
    expect(await requestPasswordReset(EMAIL)).toEqual({
      status: 'error',
      http: 429,
      code: 'too_many_requests',
      retryAfterSeconds: 59,
    });
    stubFetch(() => json(200, { verified: true }));
    expect((await verifyPasswordReset(EMAIL, '123456')).status).toBe('error');
  });
});

describe('admin-api.client (the new staff account)', () => {
  it('TC-R1-106-27 (client) the create sends the 4 fields and gives only the 3 named fields', async () => {
    const body = {
      email: 'new.one@prb.example.test',
      name: 'MITA ROY',
      role: 'prb_user',
      reason: 'Order 12/2026: new duty',
    };
    const answer = {
      id: '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11',
      initialPassword: 'fake-first-value',
      firstPasswordExpiresAt: '2026-12-11T07:00:00.000Z',
    };
    let sent = stubFetch(() => json(201, { ...answer, extra: 'x' }));
    const result = await createStaff(body);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/admin/v1/staff');
    expect(sent[0]?.init.method).toBe('POST');
    expect(JSON.parse(bodyText(sent[0]))).toEqual(body);
    // The compares give true or false: no message has the first password.
    expect(result.status).toBe('ok');
    const value = result.status === 'ok' ? result.value : undefined;
    expect(Object.keys(value ?? {}).sort()).toEqual([
      'firstPasswordExpiresAt',
      'id',
      'initialPassword',
    ]);
    expect(value?.initialPassword === answer.initialPassword).toBe(true);
    expect(value?.id).toBe(answer.id);
    expect(value?.firstPasswordExpiresAt).toBe(answer.firstPasswordExpiresAt);

    sent = stubFetch(() => json(201, { ...answer, initialPassword: undefined }));
    expect(await createStaff(body)).toEqual({
      status: 'error',
      http: 201,
      code: undefined,
      retryAfterSeconds: undefined,
    });
    expect(sent).toHaveLength(1);
  });
});
