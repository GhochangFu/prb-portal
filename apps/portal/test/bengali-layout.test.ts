// @vitest-environment jsdom
// R1-151 point 3: the root layout gives the header no language links when the setting is off.
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({ path: '/', user: undefined as object | undefined }));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'x-prb-path': world.path })),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('../lib/account-api.server.js', () => ({
  homeSessionUser: () => Promise.resolve(world.user),
  loadSessionUser: () => Promise.resolve(world.user),
}));
const { default: RootLayout } = await import('../app/layout.js');

afterEach(() => {
  vi.unstubAllEnvs();
});

async function pageAt(path: string, user?: object): Promise<Document> {
  world.path = path;
  world.user = user;
  const html = renderToStaticMarkup((await RootLayout({ children: null })) as ReactElement);
  return new DOMParser().parseFromString(html, 'text/html');
}

const USER = { name: 'ANANYA MONDAL', registrationNo: 'WBPRB26R0000001' };
const PAGES = [
  ['/', undefined],
  ['/drives', USER],
  ['/sign-up', undefined],
] as const;

describe('the header of the portal and the setting of Bengali', () => {
  it('TC-R1-151-22 (layout) off: no language link on any page, and the other controls stay', async () => {
    for (const value of [undefined, '0']) {
      vi.stubEnv('PORTAL_BENGALI', value);
      for (const [path, user] of PAGES) {
        const page = await pageAt(path, user);
        expect(page.querySelectorAll('.rb-bar-lang, [hreflang]'), path).toHaveLength(0);
        expect(page.querySelectorAll('a[href^="/bn"]'), path).toHaveLength(0);
        expect(page.querySelector('header')?.textContent, path).not.toContain('বাংলা');
        expect(page.querySelectorAll('button[name="size"]'), path).toHaveLength(3);
        expect(page.querySelectorAll('button[name="theme"]').length, path).toBeGreaterThan(1);
        expect(page.querySelectorAll('nav.rb-bar-nav'), path).toHaveLength(
          path === '/sign-up' ? 0 : 1,
        );
        expect(page.querySelectorAll('a[href="/log-out"]'), path).toHaveLength(
          user === undefined ? 0 : 1,
        );
      }
    }
  });

  it('TC-R1-151-22 (layout) on: the 2 language links as before', async () => {
    vi.stubEnv('PORTAL_BENGALI', '1');
    for (const [path, user] of PAGES) {
      const links = [...(await pageAt(path, user)).querySelectorAll('header [hreflang]')];
      expect(
        links.map((link) => [link.getAttribute('hreflang'), link.getAttribute('href')]),
        path,
      ).toEqual([
        ['en', path],
        ['bn', path === '/' ? '/bn' : `/bn${path}`],
      ]);
    }
  });
});
