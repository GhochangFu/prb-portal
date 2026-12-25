// The footer of the portal: the Board and its contact details (from the site settings, owner
// answer 10), the help links, the policies, the content owner and the date of the last update
// (GIGW). The helpline line shows only when the Board has given the number: never a placeholder
// (question Q3). About us and a policy have a link only when their page is public (R1-104).
import type { ReactElement } from 'react';
import { formatDate } from '../text/format.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';
import { languageHref } from '../text/paths.js';
import type { SiteSettings } from '../text/site-settings.js';
import { type GatedPage, POLICY_SLUGS, PORTAL_ROUTES, type PolicySlug } from './routes.js';

export interface PortalFooterProps {
  lang: Lang;
  settings: SiteSettings;
  /** A calendar date, `YYYY-MM-DD`. */
  lastUpdated: string;
  /** The pages with an approved text. No value: no link to About us or to a policy. */
  publicPages?: readonly GatedPage[] | undefined;
}

const HELP_LINKS: readonly { text: MessageKey; href: string; page?: GatedPage }[] = [
  { text: 'footer.linkHelp', href: PORTAL_ROUTES.help },
  { text: 'footer.linkQuery', href: PORTAL_ROUTES.query },
  { text: 'footer.linkFaq', href: PORTAL_ROUTES.faq },
  { text: 'footer.linkFeedback', href: PORTAL_ROUTES.feedback },
  { text: 'footer.linkAbout', href: PORTAL_ROUTES.about, page: 'about' },
  { text: 'footer.linkSitemap', href: PORTAL_ROUTES.sitemap },
];

const POLICY_TEXT: Readonly<Record<PolicySlug, MessageKey>> = {
  website: 'footer.policyWebsite',
  privacy: 'footer.policyPrivacy',
  terms: 'footer.policyTerms',
  hyperlink: 'footer.policyHyperlink',
  copyright: 'footer.policyCopyright',
  accessibility: 'footer.policyAccessibility',
};

export function PortalFooter({
  lang,
  settings,
  lastUpdated,
  publicPages = [],
}: PortalFooterProps): ReactElement {
  const helpLinks = HELP_LINKS.filter(
    ({ page }) => page === undefined || publicPages.includes(page),
  );
  const policies = POLICY_SLUGS.filter((slug) => publicPages.includes(slug));
  return (
    <footer className="rb-footer">
      <div className="rb-footer-in rb-footer-row">
        <div>
          <h2>{t(lang, 'shell.board')}</h2>
          <p>{lang === 'bn' ? settings.addressBn : settings.address}</p>
          {settings.helpline === '' ? null : (
            <p>{`${t(lang, 'footer.helpline')}: ${settings.helpline}`}</p>
          )}
        </div>
        <div>
          <h2>{t(lang, 'footer.links')}</h2>
          <ul>
            {helpLinks.map((link) => (
              <li key={link.text}>
                <a href={languageHref(link.href, lang)}>{t(lang, link.text)}</a>
              </li>
            ))}
          </ul>
        </div>
        {policies.length === 0 ? null : (
          <div>
            <h2>{t(lang, 'footer.policies')}</h2>
            <ul>
              {policies.map((slug) => (
                <li key={slug}>
                  <a href={languageHref(PORTAL_ROUTES.policy(slug), lang)}>
                    {t(lang, POLICY_TEXT[slug])}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="rb-footer-base rb-footer-row">
        <span>{t(lang, 'footer.owned')}</span>
        <span>{t(lang, 'footer.updated', { date: formatDate(lastUpdated, lang, 'long') })}</span>
      </div>
    </footer>
  );
}
