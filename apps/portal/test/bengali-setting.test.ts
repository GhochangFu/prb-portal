// R1-151 point 3: PORTAL_BENGALI hides Bengali (the default) or shows it. The other tests of the
// portal run with the setting on (vitest.config.ts).
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/display/route.js';
import { bengaliShown } from '../lib/portal-env.js';
import { safeReturnTo } from '../lib/return-to.js';
import { checkStart } from '../lib/start-check.js';
import { proxy } from '../proxy.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const setting = (value: string | undefined): void => {
  vi.stubEnv('PORTAL_BENGALI', value);
};

const ORIGIN = 'http://localhost:3101';
const answerTo = (path: string, init?: { method: string }): Response =>
  proxy(new NextRequest(`${ORIGIN}${path}`, init));

/** Path of a /bn address and the same English address. */
const MOVED = [
  ['/bn', '/'],
  ['/bn?a=1', '/?a=1'],
  ['/bn/drives?page=2&q=a%20b', '/drives?page=2&q=a%20b'],
  ['/bn/drives/efr_test/how-to-apply', '/drives/efr_test/how-to-apply'],
  ['/bn/drives/efr_test/official-pdf', '/drives/efr_test/official-pdf'],
  ['/bn/log-in?returnTo=%2Fbn%2Fdashboard', '/log-in?returnTo=%2Fbn%2Fdashboard'],
] as const;

describe('the setting PORTAL_BENGALI', () => {
  it('TC-R1-151-20 off by default, 1 is on, another value is an error', () => {
    for (const [value, shown] of [
      [undefined, false],
      ['0', false],
      ['1', true],
    ] as const) {
      setting(value);
      for (const env of ['production', 'development']) {
        vi.stubEnv('NODE_ENV', env);
        expect(bengaliShown(), `${String(value)} ${env}`).toBe(shown);
      }
    }
    for (const value of ['', '2', 'true', ' 1']) {
      setting(value);
      expect(() => bengaliShown(), value).toThrow('PORTAL_BENGALI must be 0 or 1');
    }
  });

  it('TC-R1-151-21 a wrong value ends the start with the reason and without the value', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const value of [undefined, '0', '1']) {
      setting(value);
      checkStart();
    }
    expect(exit).not.toHaveBeenCalled();
    setting('yes-please');
    checkStart();
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      'portal: the server does not start: PORTAL_BENGALI must be 0 or 1\n',
    );
  });
});

describe('the /bn addresses', () => {
  it('TC-R1-151-23 (off) a temporary redirect to the same English address', () => {
    for (const value of [undefined, '0']) {
      setting(value);
      for (const [from, to] of MOVED) {
        for (const method of ['GET', 'HEAD']) {
          const res = answerTo(from, { method });
          expect(res.status, from).toBe(307);
          expect(res.headers.get('Location'), from).toBe(`${ORIGIN}${to}`);
          expect(res.headers.get('Cache-Control'), from).toBe('no-store');
        }
      }
    }
  });

  it('TC-R1-151-24 (off) no other address gets a redirect', () => {
    setting('0');
    for (const path of ['/', '/drives', '/bnx', '/bn-help', '/drives/bn', '/help?lang=/bn']) {
      const res = answerTo(path);
      expect(res.headers.get('Location'), path).toBeNull();
      expect(res.headers.get('Content-Security-Policy'), path).toMatch(/'nonce-[^']+'/);
      expect(res.headers.get('Cache-Control'), path).toBe(path === '/' ? 'no-store' : null);
    }
  });

  it('TC-R1-151-25 (off) no open redirect and no new header line', () => {
    setting('0');
    for (const path of [
      '/bn//evil.example',
      '/bn///evil.example',
      '/bn/\\evil.example',
      '/bn/%5Cevil.example',
      '/bn/%2F%2Fevil.example',
      '/bn//evil.example?a=1',
      '/bn/%0D%0AX-Test:1',
      '/bn/@evil.example',
    ]) {
      const res = answerTo(path);
      expect(res.status, path).toBe(307);
      const location = res.headers.get('Location') ?? '';
      expect(new URL(location, ORIGIN).origin, path).toBe(ORIGIN);
      expect(location.slice(ORIGIN.length), path).toMatch(/^\/(?![/\\])/);
      expect(location, path).not.toMatch(/[\r\n]/);
      expect(res.headers.get('X-Test'), path).toBeNull();
    }
  });

  it('TC-R1-151-26 (on) the Bengali pages answer as before', () => {
    setting('1');
    for (const [from] of MOVED) {
      const res = answerTo(from);
      expect(res.headers.get('Location'), from).toBeNull();
      expect(res.headers.get('Content-Security-Policy'), from).toMatch(/'nonce-[^']+'/);
    }
    for (const path of ['/bn', '/bn/profile']) {
      expect(answerTo(path).headers.get('Cache-Control'), path).toBe('no-store');
    }
  });
});

describe('the return addresses', () => {
  it('TC-R1-151-27 the return path of the log-in is English when the setting is off', () => {
    setting('0');
    for (const [value, target] of [
      ['/bn/dashboard', '/dashboard'],
      ['/bn', '/'],
      ['/bn?a=1', '/?a=1'],
      ['/bn/drives?page=2', '/drives?page=2'],
      ['/bn/log-in', '/profile'],
      ['/bn//evil', '/profile'],
      ['/dashboard', '/dashboard'],
    ] as const) {
      expect(safeReturnTo(value, 'en'), value).toBe(target);
    }
    setting('1');
    expect(safeReturnTo('/bn/dashboard', 'en')).toBe('/bn/dashboard');
    expect(safeReturnTo('/bn', 'bn')).toBe('/bn');
  });

  // The route is a byte copy of the console route (TC-R1-38-30), so it does not know the setting: a
  // Bengali return path goes through the redirect of the proxy.
  it('TC-R1-151-28 POST /display goes back to the English page when the setting is off', async () => {
    const post = async (returnTo: string): Promise<Response> =>
      POST(
        new Request(`${ORIGIN}/display`, {
          method: 'POST',
          body: new URLSearchParams({ theme: 'dark', size: '120', returnTo }),
        }),
      );
    setting('0');
    for (const [returnTo, target] of [
      ['/bn/drives', '/drives'],
      ['/bn', '/'],
      ['/bn//evil.example', '/'],
      ['https://evil.example', '/'],
      ['/drives', '/drives'],
    ] as const) {
      const res = await post(returnTo);
      expect(res.status, returnTo).toBe(303);
      expect(res.headers.getSetCookie()).toHaveLength(2);
      const location = res.headers.get('Location') ?? '';
      const next = answerTo(location).headers.get('Location');
      expect(next?.slice(ORIGIN.length) ?? location, returnTo).toBe(target);
    }
    setting('1');
    expect((await post('/bn/drives')).headers.get('Location')).toBe('/bn/drives');
  });
});
