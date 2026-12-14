// The footer of the portal: the Board and its contact details (from the site settings, owner
// answer 10), the help links, the 7 policies, the content owner and the date of the last update
// (GIGW). The helpline line shows only when the Board has given the number: never a placeholder
// (question Q3).
import type { ReactElement } from 'react';
import { formatDate } from '../text/format.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';
import { languageHref } from '../text/paths.js';
import type { SiteSettings } from '../text/site-settings.js';
import { PORTAL_ROUTES, type PolicySlug } from './routes.js';

export interface PortalFooterProps {
  lang: Lang;
  settings: SiteSettings;
  /** A calendar date, `YYYY-MM-DD`. */
  lastUpdated: string;
}

const HELP_LINKS: readonly { text: MessageKey; href: string }[] = [
  { text: 'footer.linkHelp', href: PORTAL_ROUTES.help },
  { text: 'footer.linkQuery', href: PORTAL_ROUTES.query },
  { text: 'footer.linkFaq', href: PORTAL_ROUTES.faq },
  { text: 'footer.linkFeedback', href: PORTAL_ROUTES.feedback },
  { text: 'footer.linkSitemap', href: PORTAL_ROUTES.sitemap },
];

const POLICIES: readonly { slug: PolicySlug; text: MessageKey }[] = [
  { slug: 'website', text: 'footer.policyWebsite' },
  { slug: 'privacy', text: 'footer.policyPrivacy' },
  { slug: 'terms', text: 'footer.policyTerms' },
  { slug: 'refund', text: 'footer.policyRefund' },
  { slug: 'hyperlink', text: 'footer.policyHyperlink' },
  { slug: 'copyright', text: 'footer.policyCopyright' },
  { slug: 'accessibility', text: 'footer.policyAccessibility' },
];

export function PortalFooter({ lang, settings, lastUpdated }: PortalFooterProps): ReactElement {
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
            {HELP_LINKS.map((link) => (
              <li key={link.text}>
                <a href={languageHref(link.href, lang)}>{t(lang, link.text)}</a>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>{t(lang, 'footer.policies')}</h2>
          <ul>
            {POLICIES.map((policy) => (
              <li key={policy.slug}>
                <a href={languageHref(PORTAL_ROUTES.policy(policy.slug), lang)}>
                  {t(lang, policy.text)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="rb-footer-base rb-footer-row">
        <span>{t(lang, 'footer.owned')}</span>
        <span>{t(lang, 'footer.updated', { date: formatDate(lastUpdated, lang, 'long') })}</span>
      </div>
    </footer>
  );
}
