// The paths of the portal that the shell links to. The Bengali page is `languageHref(path, 'bn')`.

export type PolicySlug =
  'website' | 'privacy' | 'terms' | 'refund' | 'hyperlink' | 'copyright' | 'accessibility';

export const PORTAL_ROUTES = {
  home: '/',
  adverts: '/advertisements',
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
  query: '/help#query',
  feedback: '/help#feedback',
  sitemap: '/sitemap',
  policy: (slug: PolicySlug): string => `/policies/${slug}`,
} as const;

/** The items of the main navigation. Release 1 has no "Results" item (owner answer 13). */
export type PortalNavKey =
  'home' | 'adverts' | 'how' | 'faq' | 'dashboard' | 'applications' | 'admit' | 'profile';
