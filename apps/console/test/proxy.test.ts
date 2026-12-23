import {
  getRewrittenUrl,
  isRewrite,
  unstable_doesMiddlewareMatch,
} from 'next/experimental/testing/server';
import { NextRequest, type NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Loaded, MeView } from '../lib/admin-api.server.js';
import { decodeStaff, encodeStaff } from '../lib/staff-context.js';

vi.mock('../lib/admin-api.server.js', () => ({ getMe: vi.fn() }));

const { getMe } = await import('../lib/admin-api.server.js');
const { config, proxy } = await import('../proxy.js');
const getMeMock = vi.mocked(getMe);

const ORIGIN = 'http://127.0.0.1:3102';
const TOKEN = 'A'.repeat(43);
const PENDING = 'B'.repeat(43);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const PA1: MeView = {
  id: '7d0c9a36-5a8e-4b3b-9d55-0c0c7a0f6b11',
  email: 'pa1@prb.example.test',
  name: 'ANITA ROY',
  role: 'prb_admin',
  passwordMustChange: false,
  permissions: [],
};
const PU1: MeView = {
  id: '1e7f4b5a-2c43-4f0e-b0d4-6a1d1f5f8c22',
  email: 'pu1@prb.example.test',
  name: 'MITA ROY',
  role: 'prb_user',
  passwordMustChange: false,
  permissions: [{ code: 'helpdesk.search', driveCode: 'kpsi26', boardCode: null, venueCode: null }],
};

function request(
  path: string,
  options: {
    cookies?: Record<string, string>;
    headers?: Record<string, string>;
    method?: string;
  } = {},
): NextRequest {
  const headers = new Headers(options.headers);
  const cookies = Object.entries(options.cookies ?? {});
  if (cookies.length > 0) {
    headers.set('cookie', cookies.map(([name, value]) => `${name}=${value}`).join('; '));
  }
  return new NextRequest(`${ORIGIN}${path}`, { headers, method: options.method ?? 'GET' });
}

const session = { '__Host-prb_staff': TOKEN };

// The path and the query of the Location header.
function location(res: NextResponse): string | null {
  const value = res.headers.get('location');
  if (value === null) return null;
  const url = new URL(value, ORIGIN);
  return url.pathname + url.search;
}

// The value of a request header that the proxy gives to the page, or null when the page does not
// get the header.
function pageHeader(res: NextResponse, name: string): string | null {
  const names = (res.headers.get('x-middleware-override-headers') ?? '').split(',');
  if (!names.includes(name)) return null;
  return res.headers.get(`x-middleware-request-${name}`);
}

function isNext(res: NextResponse): boolean {
  return res.headers.get('x-middleware-next') === '1';
}

function me(value: MeView): Loaded<MeView> {
  return { status: 'ok', value };
}

beforeEach(() => {
  getMeMock.mockReset();
});

describe('proxy.ts: the session check', () => {
  it('TC-R1-24-03 (proxy) / with no cookie gives 303 to /sign-in', async () => {
    const res = await proxy(request('/'));
    expect(res.status).toBe(303);
    expect(location(res)).toBe('/sign-in?returnTo=%2F');
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-24-14 (proxy) the pages of the sign-in steps need their cookie', async () => {
    for (const path of ['/sign-in/code', '/sign-in/set-up', '/sign-in/recovery-codes']) {
      const res = await proxy(request(path));
      expect(res.status, path).toBe(303);
      expect(location(res), path).toBe('/sign-in');

      const pending = await proxy(
        request(path, { cookies: { '__Host-prb_staff_pending': PENDING } }),
      );
      expect(isNext(pending), path).toBe(true);
      expect(pending.headers.get('location'), path).toBeNull();

      const bad = await proxy(request(path, { cookies: { '__Host-prb_staff_pending': 'abc' } }));
      expect(bad.status, path).toBe(303);
    }
    // The recovery codes: the session cookie of the end of the enrolment is enough.
    const codes = await proxy(request('/sign-in/recovery-codes', { cookies: session }));
    expect(isNext(codes)).toBe(true);
    const code = await proxy(request('/sign-in/code', { cookies: session }));
    expect(code.status).toBe(303);
    expect(isNext(await proxy(request('/sign-in')))).toBe(true);
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-45-60 (proxy) the 2 pages of the password reset need no cookie', async () => {
    for (const path of ['/sign-in/forgot', '/sign-in/forgot/code']) {
      const res = await proxy(request(path));
      expect(isNext(res), path).toBe(true);
      expect(res.headers.get('location'), path).toBeNull();
      expect(res.headers.get('content-security-policy'), path).toContain("default-src 'self'");
      expect(res.headers.get('cache-control'), path).toBe('no-store');
      // A session cookie or a pending cookie does not change the answer.
      expect(isNext(await proxy(request(path, { cookies: session }))), path).toBe(true);
      const pending = { '__Host-prb_staff_pending': PENDING };
      expect(isNext(await proxy(request(path, { cookies: pending }))), path).toBe(true);
    }
    // Only these 2 paths: a path below them is a session page (readReturnTo gives / for a
    // path of the sign-in).
    const below = await proxy(request('/sign-in/forgot/other'));
    expect(below.status).toBe(303);
    expect(location(below)).toBe('/sign-in?returnTo=%2F');
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-24-24 (proxy) a session page with no cookie gives 303 with its returnTo', async () => {
    const cases: [string, string][] = [
      ['/dashboard?drive=kpsi26', '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26'],
      ['/account/password', '/sign-in?returnTo=%2Faccount%2Fpassword'],
      ['/no-such-page', '/sign-in?returnTo=%2Fno-such-page'],
    ];
    for (const [path, target] of cases) {
      const res = await proxy(request(path));
      expect(res.status, path).toBe(303);
      expect(location(res), path).toBe(target);
    }
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-24-24 (proxy) the public files, the health route, the display route and the other methods need no session', async () => {
    for (const path of [
      '/fonts/public-sans-latin-400-normal.woff2',
      '/logo/wbprb-logo.png',
      '/fonts',
      '/logo',
      '/api/health',
      '/display',
    ]) {
      const res = await proxy(request(path));
      expect(isNext(res), path).toBe(true);
    }
    expect(isNext(await proxy(request('/display', { method: 'POST' })))).toBe(true);
    expect(isNext(await proxy(request('/dashboard', { method: 'POST' })))).toBe(true);
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-25-64 (proxy) a write method on a helpdesk path gives 405 before any call', async () => {
    const id = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
    const cases: [string, string[]][] = [
      [`/helpdesk/candidates/${id}`, ['PUT', 'PATCH', 'DELETE', 'POST']],
      [`/helpdesk/candidates/${id}/files/kpsi26/photo`, ['PUT', 'PATCH', 'DELETE', 'POST']],
      ['/helpdesk', ['PUT', 'DELETE', 'POST', 'PATCH']],
      ['/helpdesk/search', ['PUT', 'PATCH', 'DELETE']],
    ];
    for (const [path, methods] of cases) {
      for (const method of methods) {
        for (const cookies of [{}, session]) {
          const res = await proxy(request(path, { method, cookies }));
          const label = `${method} ${path}`;
          expect(res.status, label).toBe(405);
          // R1-25 Task 12 (lead ruling 4): the file route has GET only (HEAD gives 405 too).
          expect(res.headers.get('allow'), label).toBe(
            path.includes('/files/') ? 'GET' : 'GET, HEAD',
          );
          expect(await res.text(), label).toBe('');
          expect(res.headers.get('cache-control'), label).toBe('no-store');
          expect(isNext(res), label).toBe(false);
        }
      }
    }
    // The search route takes its POST (the route checks the session itself), and the other
    // paths keep their methods.
    expect(isNext(await proxy(request('/helpdesk/search', { method: 'POST' })))).toBe(true);
    expect(isNext(await proxy(request('/helpdesky', { method: 'POST' })))).toBe(true);
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-25-62 (proxy) HEAD on the file route gives 405 with Allow GET before any call', async () => {
    const id = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
    for (const path of [
      `/helpdesk/candidates/${id}/files/kpsi26/photo`,
      `/helpdesk/candidates/${id}/files/zz99/document.madhyamik_admit`,
      `/helpdesk/candidates/${id}/files/kpsi26/photo%2F..`,
    ]) {
      for (const cookies of [{}, session]) {
        const res = await proxy(request(path, { method: 'HEAD', cookies }));
        expect(res.status, path).toBe(405);
        expect(res.headers.get('allow'), path).toBe('GET');
        expect(isNext(res), path).toBe(false);
      }
    }
    // HEAD of the other helpdesk pages: the session check as for GET.
    getMeMock.mockResolvedValue(me(PU1));
    expect(
      isNext(
        await proxy(request(`/helpdesk/candidates/${id}`, { method: 'HEAD', cookies: session })),
      ),
    ).toBe(true);
    expect(getMeMock).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-24-25 (proxy) a cookie of a wrong form or an ended session gives 303 with the notice and clears the cookie', async () => {
    const check = (res: NextResponse): void => {
      expect(res.status).toBe(303);
      expect(location(res)).toBe('/sign-in?returnTo=%2Fdashboard&notice=session-ended');
      expect(res.headers.get('set-cookie')).toMatch(/^__Host-prb_staff=; .*Max-Age=0/);
      expect(res.headers.get('set-cookie')).toMatch(/Path=\//);
      expect(res.headers.get('set-cookie')).toMatch(/Secure/);
      expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/);
    };
    // (a) a cookie of a wrong form: no call.
    check(await proxy(request('/dashboard', { cookies: { '__Host-prb_staff': 'abc' } })));
    expect(getMeMock).not.toHaveBeenCalled();
    // (b) a token of the correct form that the admin group does not know.
    getMeMock.mockResolvedValueOnce({ status: 'unauthorized' });
    check(await proxy(request('/dashboard', { cookies: session })));
    expect(getMeMock).toHaveBeenCalledTimes(1);
    expect(getMeMock.mock.calls[0]?.[0]).toBe(TOKEN);
  });

  it('TC-R1-24-23 (a) (proxy) an account that must change its password goes to /account/password', async () => {
    getMeMock.mockResolvedValue(me({ ...PA1, passwordMustChange: true }));
    const res = await proxy(request('/dashboard', { cookies: session }));
    expect(res.status).toBe(303);
    expect(location(res)).toBe('/account/password');
    for (const path of ['/account/password', '/sign-out']) {
      const page = await proxy(request(path, { cookies: session }));
      expect(isNext(page), path).toBe(true);
    }
  });

  it('TC-R1-24-31 (proxy) an admin group that does not answer gives 503 and keeps the cookie', async () => {
    getMeMock.mockResolvedValue({ status: 'unavailable' });
    const res = await proxy(request('/dashboard?drive=kpsi26', { cookies: session }));
    expect(res.status).toBe(503);
    expect(isNext(res)).toBe(false);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    const body = await res.text();
    expect(body).toContain('The console is not available now. Try again later.');
    const requestId = res.headers.get('x-request-id') ?? '';
    expect(requestId).toMatch(UUID);
    expect(body).toContain(`Request ID: ${requestId}`);
    expect(body).not.toContain('kpsi26');
    for (const status of ['forbidden', 'not_found'] as const) {
      getMeMock.mockResolvedValueOnce({ status });
      const other = await proxy(request('/', { cookies: session }));
      expect(other.status, status).toBe(503);
    }
  });

  it('TC-R1-24-34 (proxy) a page outside the functions of the role gives 403', async () => {
    getMeMock.mockResolvedValue(me(PU1));
    const res = await proxy(request('/dashboard?drive=kpsi26', { cookies: session }));
    expect(res.status).toBe(403);
    expect(isRewrite(res)).toBe(true);
    expect(new URL(getRewrittenUrl(res) ?? '').pathname).toBe('/view/no-access');
    const home = await proxy(request('/', { cookies: session }));
    expect(isRewrite(home)).toBe(false);
    expect(isNext(home)).toBe(true);
  });

  it('TC-R1-105-84 (proxy) the list of the requests has its own permission, not the one of its parent path', async () => {
    getMeMock.mockResolvedValue(me(PA1));
    for (const path of [
      '/contact-changes',
      '/contact-changes/candidates/0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4',
    ]) {
      expect(isNext(await proxy(request(path, { cookies: session }))), path).toBe(true);
    }
    for (const path of [
      '/contact-changes/requests',
      '/contact-changes/requests/0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4',
    ]) {
      expect((await proxy(request(path, { cookies: session }))).status, path).toBe(403);
    }
  });

  it('TC-R1-24-34 (proxy) a browser cannot open a status page', async () => {
    for (const path of ['/view/no-access', '/view/unavailable', '/view/x']) {
      const res = await proxy(request(path, { cookies: session }));
      expect(isRewrite(res), path).toBe(true);
      expect(new URL(getRewrittenUrl(res) ?? '').pathname, path).not.toMatch(/^\/view\/./);
    }
    expect(getMeMock).not.toHaveBeenCalled();
  });

  it('TC-R1-24-34 (proxy) the second run for the target of a rewrite keeps the headers of the first run', async () => {
    getMeMock.mockResolvedValue(me(PU1));
    const first = await proxy(request('/dashboard', { cookies: session }));
    const mark = pageHeader(first, 'x-prb-rewrite');
    expect(mark).toMatch(UUID);
    expect(decodeStaff(pageHeader(first, 'x-prb-staff'))).toEqual(PU1);
    const second = await proxy(
      request('/view/no-access', { cookies: session, headers: { 'x-prb-rewrite': mark ?? '' } }),
    );
    expect(isNext(second)).toBe(true);
    expect(isRewrite(second)).toBe(false);
    expect(getMeMock).toHaveBeenCalledTimes(1);
    // A browser cannot send the mark: a wrong value is removed and the request is checked.
    const spoofed = await proxy(
      request('/dashboard', { cookies: session, headers: { 'x-prb-rewrite': 'x' } }),
    );
    expect(spoofed.status).toBe(403);
    expect(pageHeader(spoofed, 'x-prb-rewrite')).toBe(mark);
    expect(getMeMock).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-24-36 (proxy) the role comes from the admin group for each request', async () => {
    getMeMock
      .mockResolvedValueOnce(me(PA1))
      .mockResolvedValueOnce(me({ ...PA1, role: 'prb_user' }));
    const first = await proxy(request('/dashboard', { cookies: session }));
    expect(isNext(first)).toBe(true);
    expect(decodeStaff(pageHeader(first, 'x-prb-staff'))).toEqual(PA1);
    const second = await proxy(request('/dashboard', { cookies: session }));
    expect(second.status).toBe(403);
    expect(getMeMock).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-24-70 (proxy) the client address is the last entry of X-Forwarded-For', async () => {
    const bad = await proxy(
      request('/dashboard', {
        cookies: session,
        headers: { 'x-forwarded-for': "1.2.3.4'; drop table audit_event--" },
      }),
    );
    expect(bad.status).toBe(400);
    expect(await bad.text()).toBe('');
    expect(getMeMock).not.toHaveBeenCalled();

    getMeMock.mockResolvedValue(me(PA1));
    await proxy(
      request('/dashboard', {
        cookies: session,
        headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.7', 'user-agent': 'prb-test/1.0' },
      }),
    );
    const forward = getMeMock.mock.calls[0]?.[1];
    expect(forward).toMatchObject({ ip: '203.0.113.7', userAgent: 'prb-test/1.0' });
    expect(forward?.requestId).toMatch(UUID);
  });

  it('TC-R1-46-71 (proxy) the proxy reads the client address with TRUST_PROXY_HOPS', async () => {
    getMeMock.mockResolvedValue(me(PA1));
    const header = '198.51.100.9, 203.0.113.7, 10.0.0.1';
    try {
      vi.stubEnv('TRUST_PROXY_HOPS', '2');
      await proxy(
        request('/dashboard', { cookies: session, headers: { 'x-forwarded-for': header } }),
      );
      expect(getMeMock.mock.calls[0]?.[1]).toMatchObject({ ip: '203.0.113.7' });
      vi.stubEnv('TRUST_PROXY_HOPS', '0');
      await proxy(
        request('/dashboard', { cookies: session, headers: { 'x-forwarded-for': header } }),
      );
      expect(getMeMock.mock.calls[1]?.[1]?.ip).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('TC-R1-24-68 (proxy) each answer has no-store and the CSP, and the page gets only the headers of the proxy', async () => {
    const scriptSrc = (csp: string): string =>
      csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
    const answers: [string, NextResponse][] = [];
    const spoofed = {
      'x-prb-staff': encodeStaff({ ...PA1, role: 'super_admin' }),
      'x-prb-request-id': 'spoofed',
    };
    answers.push(['next', await proxy(request('/sign-in', { headers: spoofed }))]);
    answers.push(['303', await proxy(request('/dashboard', { headers: spoofed }))]);
    getMeMock.mockResolvedValueOnce(me(PU1));
    answers.push([
      '403',
      await proxy(request('/dashboard', { cookies: session, headers: spoofed })),
    ]);
    getMeMock.mockResolvedValueOnce({ status: 'unavailable' });
    answers.push([
      '503',
      await proxy(request('/dashboard', { cookies: session, headers: spoofed })),
    ]);
    getMeMock.mockResolvedValueOnce(me(PA1));
    answers.push(['session', await proxy(request('/', { cookies: session, headers: spoofed }))]);
    for (const [name, res] of answers) {
      expect(res.headers.get('cache-control'), name).toContain('no-store');
      const csp = res.headers.get('content-security-policy') ?? '';
      expect(scriptSrc(csp), name).toMatch(/'nonce-[^']+'/);
      expect(scriptSrc(csp), name).not.toContain("'unsafe-inline'");
      expect(csp, name).toContain("connect-src 'self'");
      expect(res.headers.get('x-request-id'), name).toMatch(UUID);
    }
    const [, signIn] = answers[0] as [string, NextResponse];
    expect(pageHeader(signIn, 'x-prb-staff')).toBeNull();
    expect(pageHeader(signIn, 'x-prb-request-id')).toBe(signIn.headers.get('x-request-id'));
    const [, home] = answers[4] as [string, NextResponse];
    expect(decodeStaff(pageHeader(home, 'x-prb-staff'))).toEqual(PA1);
    expect(pageHeader(home, 'x-prb-request-id')).toBe(home.headers.get('x-request-id'));
  });
});

describe('proxy.ts: a prefetch request', () => {
  const PREFETCH: Record<string, string>[] = [
    { 'next-router-prefetch': '1' },
    { purpose: 'prefetch' },
    { purpose: 'Prefetch' },
  ];

  it('TC-R1-24-24 (prefetch) the matcher runs the proxy for a prefetch request of each page', () => {
    for (const headers of PREFETCH) {
      for (const path of ['/account/password', '/sign-in/set-up', '/sign-in/recovery-codes', '/']) {
        expect(
          unstable_doesMiddlewareMatch({
            config,
            url: `${ORIGIN}${path}`,
            headers: { ...headers },
          }),
          `${path} ${JSON.stringify(headers)}`,
        ).toBe(true);
      }
    }
    for (const matcher of config.matcher) expect(matcher).not.toHaveProperty('missing');
    // The static files of Next.js need no proxy.
    for (const path of ['/_next/static/chunks/a.js', '/_next/image', '/favicon.ico']) {
      expect(unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}` }), path).toBe(false);
    }
  });

  it('TC-R1-24-24 (prefetch) a prefetch request with no session gives 303, and with a session the CSP and no-store', async () => {
    for (const headers of PREFETCH) {
      const res = await proxy(request('/account/password', { headers }));
      expect(res.status).toBe(303);
      expect(location(res)).toBe('/sign-in?returnTo=%2Faccount%2Fpassword');
      const setUp = await proxy(request('/sign-in/set-up', { headers }));
      expect(setUp.status).toBe(303);
      expect(location(setUp)).toBe('/sign-in');
    }
    getMeMock.mockResolvedValue(me(PA1));
    const page = await proxy(
      request('/dashboard', { cookies: session, headers: { 'next-router-prefetch': '1' } }),
    );
    expect(isNext(page)).toBe(true);
    expect(page.headers.get('cache-control')).toContain('no-store');
    expect(page.headers.get('content-security-policy')).toMatch(/'nonce-[^']+'/);
    expect(decodeStaff(pageHeader(page, 'x-prb-staff'))).toEqual(PA1);
  });
});

describe('proxy.ts: the end of a session that a page found', () => {
  const ENDED = '/sign-in?returnTo=%2Fdashboard%3Fdrive%3Dkpsi26&notice=session-ended';
  const path = `/sign-in/ended?returnTo=${encodeURIComponent('/dashboard?drive=kpsi26')}`;
  const cleared = (res: NextResponse): boolean =>
    /^__Host-prb_staff=; .*Max-Age=0/.test(res.headers.get('set-cookie') ?? '');

  it('TC-R1-24-25 (page) /sign-in/ended clears the cookie of a session that the admin group ended', async () => {
    getMeMock.mockResolvedValueOnce({ status: 'unauthorized' });
    const ended = await proxy(request(path, { cookies: session }));
    expect(ended.status).toBe(303);
    expect(location(ended)).toBe(ENDED);
    expect(cleared(ended)).toBe(true);
    expect(ended.headers.get('content-security-policy')).toMatch(/'nonce-/);

    const bad = await proxy(request(path, { cookies: { '__Host-prb_staff': 'abc' } }));
    expect(location(bad)).toBe(ENDED);
    expect(cleared(bad)).toBe(true);

    const none = await proxy(request(path));
    expect(location(none)).toBe(ENDED);
    expect(cleared(none)).toBe(false);
    expect(getMeMock).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-24-25 (page) /sign-in/ended keeps the cookie of a session that the admin group knows', async () => {
    // A link of another site cannot sign a staff member out.
    getMeMock.mockResolvedValueOnce(me(PA1));
    const kept = await proxy(request(path, { cookies: session }));
    expect(kept.status).toBe(303);
    expect(location(kept)).toBe(ENDED);
    expect(kept.headers.get('set-cookie')).toBeNull();
    const evil = await proxy(request('/sign-in/ended?returnTo=https%3A%2F%2Fevil.example%2F'));
    expect(location(evil)).toBe('/sign-in?returnTo=%2F&notice=session-ended');
  });
});
