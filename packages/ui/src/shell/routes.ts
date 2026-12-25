// The paths of the portal that the shell links to. The Bengali page is `languageHref(path, 'bn')`.

/** The policies, in the order of the footer. No refund page: the portal takes no payment (R1-104). */
export const POLICY_SLUGS = [
  'website',
  'privacy',
  'terms',
  'hyperlink',
  'copyright',
  'accessibility',
] as const;

export type PolicySlug = (typeof POLICY_SLUGS)[number];

/** A page that is public only when the Board approved its text (R1-104). */
export type GatedPage = 'about' | PolicySlug;

export const PORTAL_ROUTES = {
  home: '/',
  adverts: '/drives',
  how: '/help#how',
  faq: '/help#faq',
  dashboard: '/dashboard',
  applications: '/applications',
  admit: '/admit-cards',
  profile: '/profile',
  logIn: '/log-in',
  signUp: '/sign-up',
  logOut: '/log-out',
  help: '/help',
  about: '/about',
  query: '/help#query',
  feedback: '/help#feedback',
  sitemap: '/sitemap',
  policy: (slug: PolicySlug): string => `/policies/${slug}`,
} as const;

/** The items of the main navigation. Release 1 has no "Results" item (owner answer 13). */
export type PortalNavKey =
  'home' | 'adverts' | 'how' | 'faq' | 'dashboard' | 'applications' | 'admit' | 'profile';
