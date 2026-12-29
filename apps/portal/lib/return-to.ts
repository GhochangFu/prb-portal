// The return path of the log-in page (TC-R1-44-05): only a safe path of this site, never a page of
// the account flows (no loop) and never an other site (no open redirect).
import { languageHref, PORTAL_ROUTES, safePath, type Lang } from '@prb/ui';
import { NO_RETURN_PAGES } from './account-paths';
import { bengaliShown } from './portal-env';

const RETURN_TO_MAX = 512;
// A path and an optional query of letters, digits, _, -, / (= and & in the query). Thus no %, no :
// and no \.
const RETURN_TO_PATTERN = /^\/[A-Za-z0-9_/-]*(\?[A-Za-z0-9_=&-]*)?$/;

function withoutLangPrefix(path: string): string {
  if (path === '/bn') return '/';
  if (path.startsWith('/bn/')) return path.slice('/bn'.length);
  if (path.startsWith('/bn?')) return `/${path.slice('/bn'.length)}`;
  return path;
}

/** The value when it is a safe path of this site that is not a log-in, log-out, sign-up or reset
 *  page. If not: /profile, or /bn/profile for bn. With Bengali off (R1-151) a /bn path gives its
 *  English path. */
export function safeReturnTo(value: string | string[] | null | undefined, lang: Lang): string {
  const fallback = languageHref(PORTAL_ROUTES.profile, lang);
  if (typeof value !== 'string' || value.length < 1 || value.length > RETURN_TO_MAX) {
    return fallback;
  }
  if (safePath(value) !== value || !RETURN_TO_PATTERN.test(value)) return fallback;
  const path = withoutLangPrefix(value);
  if (NO_RETURN_PAGES.some((page) => path.startsWith(page))) return fallback;
  if (bengaliShown()) return value;
  // The path after /bn can start with //: that is not a path of this site.
  return safePath(path) === path ? path : fallback;
}
