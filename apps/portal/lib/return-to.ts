// The return path of the log-in page (TC-R1-44-05): only a safe path of this site, never a page of
// the account flows (no loop) and never an other site (no open redirect).
import { languageHref, PORTAL_ROUTES, safePath, type Lang } from '@prb/ui';

const RETURN_TO_MAX = 512;
// A path and an optional query of letters, digits, _, -, / (= and & in the query). Thus no %, no :
// and no \.
const RETURN_TO_PATTERN = /^\/[A-Za-z0-9_/-]*(\?[A-Za-z0-9_=&-]*)?$/;
const FLOW_PAGES = ['/log-in', '/log-out', '/sign-up', '/reset-password'];

function withoutLangPrefix(path: string): string {
  if (path === '/bn') return '/';
  if (path.startsWith('/bn/') || path.startsWith('/bn?')) return path.slice('/bn'.length);
  return path;
}

/** The value when it is a safe path of this site that is not a log-in, log-out, sign-up or reset
 *  page. If not: /profile, or /bn/profile for bn. */
export function safeReturnTo(value: string | string[] | null | undefined, lang: Lang): string {
  const fallback = languageHref(PORTAL_ROUTES.profile, lang);
  if (typeof value !== 'string' || value.length < 1 || value.length > RETURN_TO_MAX) {
    return fallback;
  }
  if (safePath(value) !== value || !RETURN_TO_PATTERN.test(value)) return fallback;
  const path = withoutLangPrefix(value);
  if (FLOW_PAGES.some((page) => path.startsWith(page))) return fallback;
  return value;
}
