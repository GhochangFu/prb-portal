// The paths of the profile pages (R1-12).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** The preview of the full profile (R1-152). */
export const PREVIEW_PATH = '/profile/preview';

/** The log-in page with the return path of a profile page (default: /profile) in the same language. */
export function logInHref(lang: Lang, page: string = PORTAL_ROUTES.profile): string {
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(languageHref(page, lang))}`;
}

/** The form of a section on the profile page; the contact section has no form (its 2 links). */
export function sectionEditHref(lang: Lang, section: string): string {
  const query = section === 'contact' ? '' : `?edit=${section}`;
  return `${languageHref(PORTAL_ROUTES.profile, lang)}${query}#${section}`;
}
