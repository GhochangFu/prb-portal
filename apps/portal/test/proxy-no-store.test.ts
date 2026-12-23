// The proxy of the portal sends Cache-Control: no-store on each account page (TC-R1-44-77).
// apps/ui-gallery keeps a byte copy of proxy.ts (TC-R1-38-83), so proxy.ts loads no file of lib/:
// it has its own list, and this test keeps that list equal to ACCOUNT_ROUTES.
import { readFileSync } from 'node:fs';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_ROUTES } from '../lib/account-paths.js';
import { config, proxy } from '../proxy.js';

function cacheOf(path: string): string | null {
  return proxy(new NextRequest(`http://localhost${path}`)).headers.get('Cache-Control');
}

describe('the proxy and the account pages', () => {
  it('TC-R1-44-77 (proxy) proxy.ts imports nothing from lib/, so the gallery copy stays whole', () => {
    const source = readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/from '\.\/lib\//);
  });

  it('TC-R1-44-77 (proxy) each page of ACCOUNT_ROUTES, in each language, has no-store', () => {
    for (const route of Object.values(ACCOUNT_ROUTES)) {
      expect(cacheOf(route), route).toBe('no-store');
      expect(cacheOf(`/bn${route}`), `/bn${route}`).toBe('no-store');
    }
    expect(cacheOf('/drives')).toBeNull();
    expect(cacheOf('/account')).toBeNull();
  });

  it('TC-R1-14-63 (proxy) the application pages show profile values: no-store in each language', () => {
    for (const path of [
      '/drives/wbp_cons_2024/apply',
      '/bn/drives/wbp_cons_2024/apply',
      '/drives/kp_si_2023/apply',
    ]) {
      expect(cacheOf(path), path).toBe('no-store');
    }
    // The drive list and other drive paths keep their own headers.
    for (const path of ['/drives', '/bn/drives', '/drives/wbp_cons_2024', '/drives/a/b/apply']) {
      expect(cacheOf(path), path).toBeNull();
    }
  });

  it('TC-R1-62-19 (proxy) the dashboard shows the name of the session: no-store in each language', () => {
    expect(cacheOf('/dashboard')).toBe('no-store');
    expect(cacheOf('/bn/dashboard')).toBe('no-store');
    expect(cacheOf('/dashboard/x')).toBeNull();
    expect(cacheOf('/dashboards')).toBeNull();
    const portal = readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8');
    const gallery = readFileSync(new URL('../../ui-gallery/proxy.ts', import.meta.url), 'utf8');
    expect(gallery).toBe(portal);
  });

  it('TC-R1-62-44 (proxy) the Admit cards page needs a session: no-store in each language', () => {
    expect(cacheOf('/admit-cards')).toBe('no-store');
    expect(cacheOf('/bn/admit-cards')).toBe('no-store');
    expect(cacheOf('/admit-cards/x')).toBeNull();
    expect(cacheOf('/admit-cardsx')).toBeNull();
    const portal = readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8');
    const gallery = readFileSync(new URL('../../ui-gallery/proxy.ts', import.meta.url), 'utf8');
    expect(gallery).toBe(portal);
  });

  it('TC-R1-97-38 (proxy) the home page has no-store', () => {
    // The header of the home page has the name of the session.
    expect(cacheOf('/')).toBe('no-store');
    expect(cacheOf('/bn')).toBe('no-store');
    expect(cacheOf('/drives')).toBeNull();
    expect(cacheOf('/applications')).toBeNull();
    const portal = readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8');
    const gallery = readFileSync(new URL('../../ui-gallery/proxy.ts', import.meta.url), 'utf8');
    expect(gallery).toBe(portal);
  });

  // A client sets these headers as it likes: they must not skip the proxy (the CSP and no-store).
  it('TC-R1-44-77 (prefetch) a prefetch request of an account page runs the proxy', () => {
    const prefetch: Record<string, string>[] = [
      { 'next-router-prefetch': '1' },
      { purpose: 'prefetch' },
      { purpose: 'Prefetch' },
    ];
    const pages = ['/profile', ...Object.values(ACCOUNT_ROUTES)];
    for (const headers of prefetch) {
      for (const path of [...pages, ...pages.map((page) => `/bn${page}`)]) {
        const url = `http://localhost${path}`;
        expect(unstable_doesMiddlewareMatch({ config, url, headers }), path).toBe(true);
        const res = proxy(new NextRequest(url, { headers }));
        expect(res.headers.get('Cache-Control'), path).toBe('no-store');
        expect(res.headers.get('Content-Security-Policy'), path).toMatch(/'nonce-[^']+'/);
      }
    }
    for (const matcher of config.matcher) expect(matcher).not.toHaveProperty('missing');
    for (const path of ['/_next/static/chunks/a.js', '/_next/image', '/favicon.ico']) {
      const url = `http://localhost${path}`;
      expect(unstable_doesMiddlewareMatch({ config, url }), path).toBe(false);
    }
  });
});
