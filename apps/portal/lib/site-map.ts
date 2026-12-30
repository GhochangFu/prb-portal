// The pages of the sitemap (R1-104): only pages that a visitor can open with no log-in.
import { type GatedPage, POLICY_SLUGS, PORTAL_ROUTES } from '@prb/ui';
import { ACCOUNT_ROUTES } from './account-paths';
import { GATED_PAGES, pathOfText } from './page-texts';
import { PREVIEW_PATH } from './profile-paths';

/**
 * Each page of the portal: `listed` is always in the sitemap. `notListed` is not: a page that needs
 * a session, the end of the sign-up, the page of 1 advertisement (the home page has its link), or a
 * page with an approval state (in the sitemap only when approved). A test compares the 2 lists with the folder `app`.
 */
export const SITE_PAGES = {
  listed: [
    PORTAL_ROUTES.home,
    ACCOUNT_ROUTES.signUp,
    ACCOUNT_ROUTES.logIn,
    ACCOUNT_ROUTES.resetPassword,
    ACCOUNT_ROUTES.contactRequest,
    PORTAL_ROUTES.help,
    PORTAL_ROUTES.sitemap,
  ],
  notListed: [
    ACCOUNT_ROUTES.signUpDone,
    ACCOUNT_ROUTES.logOut,
    ACCOUNT_ROUTES.changeMobile,
    ACCOUNT_ROUTES.changeEmail,
    PORTAL_ROUTES.dashboard,
    PORTAL_ROUTES.adverts,
    PORTAL_ROUTES.applications,
    PORTAL_ROUTES.admit,
    PORTAL_ROUTES.profile,
    PREVIEW_PATH,
    '/drives/[code]',
    '/drives/[code]/apply',
    '/drives/[code]/how-to-apply',
    PORTAL_ROUTES.about,
    '/policies/[slug]',
  ],
} as const;

export interface SitemapGroup {
  name: 'start' | 'help' | 'policies';
  paths: readonly string[];
}

/** The groups of the sitemap. `pages`: the pages with an approved text. No group is empty. */
export function sitemapGroups(pages: readonly GatedPage[]): SitemapGroup[] {
  const isPolicy = (page: GatedPage): boolean => POLICY_SLUGS.some((slug) => slug === page);
  const shown = GATED_PAGES.filter((page) => pages.includes(page));
  const help: readonly string[] = [PORTAL_ROUTES.help, PORTAL_ROUTES.sitemap];
  const groups: SitemapGroup[] = [
    { name: 'start', paths: SITE_PAGES.listed.filter((path) => !help.includes(path)) },
    {
      name: 'help',
      paths: [
        PORTAL_ROUTES.help,
        ...shown.filter((page) => !isPolicy(page)).map(pathOfText),
        PORTAL_ROUTES.sitemap,
      ],
    },
    { name: 'policies', paths: shown.filter(isPolicy).map(pathOfText) },
  ];
  return groups.filter((group) => group.paths.length > 0);
}
