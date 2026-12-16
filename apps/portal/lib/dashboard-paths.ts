// The paths of the dashboard frame (R1-62, lead decision L3).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** `/log-in?returnTo=%2Fdashboard`, `/bn/log-in?returnTo=%2Fbn%2Fdashboard`. */
export function dashboardLogInHref(lang: Lang): string {
  const back = languageHref(PORTAL_ROUTES.dashboard, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}
