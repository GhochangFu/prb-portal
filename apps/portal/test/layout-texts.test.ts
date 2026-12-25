// @vitest-environment jsdom
// R1-104: the root layout gives the footer the date of the shown text and the public pages.
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PageTexts } from '../lib/page-texts.js';
import { committedTexts } from '../lib/page-texts.js';
import { F_BOTH, F_EN } from './page-texts-fixtures.js';

const world = vi.hoisted((): { path: string; texts: unknown } => ({ path: '/', texts: undefined }));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'x-prb-path': world.path })),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('../lib/account-api.server.js', () => ({
  homeSessionUser: () => Promise.resolve(undefined),
  loadSessionUser: () => Promise.resolve(undefined),
}));
vi.mock('../lib/page-texts.js', async (load) => {
  const present = await load<typeof import('../lib/page-texts.js')>();
  return {
    ...present,
    committedTexts: () => (world.texts as PageTexts | undefined) ?? present.committedTexts(),
  };
});
const COMMITTED = committedTexts();
const { default: RootLayout } = await import('../app/layout.js');

async function footerOf(path: string, texts: PageTexts): Promise<HTMLElement> {
  world.path = path;
  world.texts = texts;
  const html = renderToStaticMarkup((await RootLayout({ children: null })) as ReactElement);
  const page = new DOMParser().parseFromString(html, 'text/html');
  return page.querySelector('footer') as HTMLElement;
}

describe('the root layout', () => {
  it('TC-R1-104-36 (layout) the footer has the date of the text of the page', async () => {
    const { help } = COMMITTED;
    const later = { ...F_BOTH, help: { ...help, en: { ...help.en, approvedOn: '2027-03-05' } } };
    for (const [path, texts, date] of [
      ['/policies/privacy', later, '15 January 2027'],
      ['/bn/policies/privacy', later, '২০ ফেব্রুয়ারি ২০২৭'],
      ['/bn/policies/privacy', F_EN, '১৫ জানুয়ারি ২০২৭'],
      ['/help', later, '5 March 2027'],
      ['/', later, '24 December 2026'],
      ['/sitemap', later, '24 December 2026'],
      ['/no-such-page', later, '24 December 2026'],
    ] as const) {
      expect((await footerOf(path, texts)).textContent, path).toContain(date);
    }
  });

  it('TC-R1-104-12 (layout) the footer has the link of each approved page', async () => {
    const policies = async (texts: PageTexts): Promise<(string | null)[]> =>
      [...(await footerOf('/', texts)).querySelectorAll('a[href^="/policies/"]')].map((link) =>
        link.getAttribute('href'),
      );
    expect(await policies(F_EN)).toEqual(['/policies/privacy']);
    expect(await policies(COMMITTED)).toEqual([]);
  });
});
