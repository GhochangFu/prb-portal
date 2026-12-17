// The dashboard frame (R1-62, revamp §6.5, lead decision L3): the h1, 1 lead line and the 4
// destinations of the menu as links in compact cards. The content of the dashboard comes with a
// later item. The page needs a session; it reads only the account that the shell header reads
// (planner decision P8: the same cached request) and gives no value of it to the screen.
import { languageHref, PageHeader, pageTitle, PORTAL_ROUTES, t, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadAccount } from '../../lib/candidate-api.server';
import { dashboardLogInHref } from '../../lib/dashboard-paths';

/** The 4 destinations, in the order of the menu. */
const DESTS = ['adverts', 'applications', 'admit', 'profile'] as const;

/** { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' } */
export function dashboardMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' };
}

/** The page /dashboard or /bn/dashboard. No session: redirect(dashboardLogInHref(lang)). */
export async function dashboardPage(lang: Lang): Promise<ReactElement> {
  const loaded = await loadAccount((await cookies()).get(SESSION_COOKIE)?.value);
  if (loaded.status !== 'ok') redirect(dashboardLogInHref(lang));
  return <DashboardScreen lang={lang} />;
}

/** The h1, the lead line and the 4 destinations. It reads no data and makes no request. */
export function DashboardScreen({ lang }: { lang: Lang }): ReactElement {
  return (
    <>
      <PageHeader title={t(lang, 'nav.dashboard')} lead={t(lang, 'dashboard.lead')} />
      <ul className="rb-dash rb-compact">
        {DESTS.map((key) => (
          <li key={key}>
            <a className="rb-dash-card" href={languageHref(PORTAL_ROUTES[key], lang)}>
              {t(lang, `nav.${key}`)}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
