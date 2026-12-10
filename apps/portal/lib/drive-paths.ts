// The paths of the drive list page (R1-13).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** `/log-in?returnTo=%2Fdrives`, `/bn/log-in?returnTo=%2Fbn%2Fdrives`. */
export function drivesLogInHref(lang: Lang): string {
  const back = languageHref(PORTAL_ROUTES.adverts, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}

/** `/drives/<driveCode>/apply` in the language (planner decision P12: R1-14 makes the page). */
export function startHref(driveCode: string, lang: Lang): string {
  return languageHref(`${PORTAL_ROUTES.adverts}/${encodeURIComponent(driveCode)}/apply`, lang);
}
