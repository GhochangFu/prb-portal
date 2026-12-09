// The paths of the profile pages (R1-12).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** The log-in page with the return path of the profile page in the same language. */
export function logInHref(lang: Lang): string {
  const back = languageHref(PORTAL_ROUTES.profile, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}
