// The paths of the page My applications (R1-23).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** `/log-in?returnTo=%2Fapplications`, `/bn/log-in?returnTo=%2Fbn%2Fapplications`. */
export function applicationsLogInHref(lang: Lang): string {
  const back = languageHref(PORTAL_ROUTES.applications, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}

/** The link of a next action in the language (planner decision P1: the API gives no language). */
export function actionHref(href: string, lang: Lang): string {
  return languageHref(href, lang);
}
