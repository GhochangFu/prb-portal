// The paths of the dashboard frame (R1-62, lead decision L3) and of the minimal Admit cards page
// (R1-62, owner answer OQ3 (b)).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** The log-in page in the language, with the page in the language as the return path. */
function logInHrefTo(route: string, lang: Lang): string {
  const back = languageHref(route, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}

/** `/log-in?returnTo=%2Fdashboard`, `/bn/log-in?returnTo=%2Fbn%2Fdashboard`. */
export function dashboardLogInHref(lang: Lang): string {
  return logInHrefTo(PORTAL_ROUTES.dashboard, lang);
}

/** `/log-in?returnTo=%2Fadmit-cards`, `/bn/log-in?returnTo=%2Fbn%2Fadmit-cards`. */
export function admitCardsLogInHref(lang: Lang): string {
  return logInHrefTo(PORTAL_ROUTES.admit, lang);
}
