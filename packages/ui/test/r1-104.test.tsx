// @vitest-environment jsdom
// R1-104: the footer has a link only to a page that is public, and nothing about a refund.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import bn from '../i18n/bn.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { type GatedPage, POLICY_SLUGS, PORTAL_ROUTES, PortalFooter } from '../src/shell/index.js';
import { LANGS, loadSiteSettings } from '../src/text/index.js';

function footer(lang: 'en' | 'bn', publicPages?: readonly GatedPage[]): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <PortalFooter
      lang={lang}
      settings={loadSiteSettings()}
      lastUpdated="2026-12-24"
      {...(publicPages === undefined ? {} : { publicPages })}
    />,
  );
  return host;
}

const hrefs = (host: HTMLElement): (string | null)[] =>
  [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
const headings = (host: HTMLElement): string[] =>
  [...host.querySelectorAll('h2')].map((h) => h.textContent);

const HELP = ['/help', '/help#query', '/help#faq', '/help#feedback'];

describe('the footer and the public pages', () => {
  it('TC-R1-104-12 with no public page there is no policy link, no heading and no empty list', () => {
    for (const pages of [undefined, []]) {
      const host = footer('en', pages);
      expect(hrefs(host)).toEqual([...HELP, '/sitemap']);
      expect(headings(host)).not.toContain('Policies');
      expect([...host.querySelectorAll('ul')].every((ul) => ul.children.length > 0)).toBe(true);
    }
    expect(headings(footer('bn', []))).not.toContain('নীতি');
  });

  it('TC-R1-104-12 only a public page has a link, in the fixed order', () => {
    expect(hrefs(footer('en', ['privacy']))).toEqual([...HELP, '/sitemap', '/policies/privacy']);
    expect(hrefs(footer('bn', ['privacy']))).toContain('/bn/policies/privacy');
    const all = footer('en', [...POLICY_SLUGS].reverse());
    expect(hrefs(all).slice(-6)).toEqual(POLICY_SLUGS.map((slug) => `/policies/${slug}`));
    expect(hrefs(footer('en', ['about', 'terms']))).toEqual([
      ...HELP,
      '/about',
      '/sitemap',
      '/policies/terms',
    ]);
  });

  it('TC-R1-104-14 the route list has 6 policies and About us, and no refund', () => {
    expect(POLICY_SLUGS).toEqual([
      'website',
      'privacy',
      'terms',
      'hyperlink',
      'copyright',
      'accessibility',
    ]);
    expect(PORTAL_ROUTES.about).toBe('/about');
    for (const lang of LANGS) {
      expect(hrefs(footer(lang, ['about', ...POLICY_SLUGS])).join(' ')).not.toMatch(/refund/i);
    }
    for (const messages of [en, bn]) {
      expect(Object.keys(messages).filter((key) => /refund/i.test(key))).toEqual([]);
    }
  });
});
