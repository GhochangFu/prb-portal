// The sitemap (server, R1-104): the pages that a visitor can open with no log-in.
import { type GatedPage, type Lang, languageHref, type MessageKey, PageHeader, t } from '@prb/ui';
import type { ReactElement } from 'react';
import { ACCOUNT_ROUTES } from '../../lib/account-paths';
import { GATED_PAGES, pathOfText } from '../../lib/page-texts';
import { type SitemapGroup, sitemapGroups } from '../../lib/site-map';
import { type AccountMessageKey, at } from '../account/messages';
import { TEXT_TITLES } from './titles';

const GROUP_TITLES: Readonly<Record<SitemapGroup['name'], MessageKey>> = {
  start: 'sitemap.start',
  help: 'footer.links',
  policies: 'footer.policies',
};

const ACCOUNT_TITLES: Readonly<Record<string, AccountMessageKey>> = {
  [ACCOUNT_ROUTES.signUp]: 'account.signUp.title',
  [ACCOUNT_ROUTES.logIn]: 'account.logIn.title',
  [ACCOUNT_ROUTES.resetPassword]: 'account.reset.title',
};

const PAGE_TITLES: Readonly<Record<string, MessageKey>> = {
  '/': 'nav.home',
  [ACCOUNT_ROUTES.contactRequest]: 'contactRequest.title',
  '/help': TEXT_TITLES.help,
  '/sitemap': 'footer.linkSitemap',
  ...Object.fromEntries(GATED_PAGES.map((page) => [pathOfText(page), TEXT_TITLES[page]])),
};

function titleOf(path: string, lang: Lang): string {
  const account = ACCOUNT_TITLES[path];
  if (account !== undefined) return at(lang, account);
  const title = PAGE_TITLES[path];
  if (title === undefined) throw new Error(`the sitemap has no title for ${path}`);
  return t(lang, title);
}

export function SitemapPage({
  lang,
  pages,
}: {
  lang: Lang;
  /** The pages with an approved text. */
  pages: readonly GatedPage[];
}): ReactElement {
  return (
    <>
      <PageHeader title={t(lang, 'footer.linkSitemap')} lead={t(lang, 'sitemap.lead')} />
      <div className="rb-sitemap">
        {sitemapGroups(pages).map(({ name, paths }) => (
          <section key={name} aria-labelledby={`sitemap-${name}`}>
            <h2 id={`sitemap-${name}`}>{t(lang, GROUP_TITLES[name])}</h2>
            <ul>
              {paths.map((path) => (
                <li key={path}>
                  <a href={languageHref(path, lang)}>{titleOf(path, lang)}</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
