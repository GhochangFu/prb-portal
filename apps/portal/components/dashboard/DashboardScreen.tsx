// The dashboard (R1-62, revamp §6.5; R1-97 Task B3): the h1, the next action with the 1 primary link,
// the 4 tiles, the applications and the important dates. The page needs a session. The screen has
// only counts, names of drives, dates and states: no value of the profile or of an answer. Each part
// has its own state, so 1 failed request does not make the page fail.
import { PageHeader, pageTitle, t, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import { dashboardLogInHref } from '../../lib/dashboard-paths';
import { ApplicationList } from './ApplicationList';
import { loadDashboard, type DashboardData } from './data';
import { Dates } from './Dates';
import { nextActionOf, type NextAction } from './next-action';
import { NextActionBand } from './NextAction';
import { Tiles } from './Tiles';

/** { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' } */
export function dashboardMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' };
}

/** The page /dashboard or /bn/dashboard. No session: redirect(dashboardLogInHref(lang)). */
export async function dashboardPage(lang: Lang): Promise<ReactElement> {
  const data = await loadDashboard((await cookies()).get(SESSION_COOKIE)?.value, lang);
  if (data === 'unauthorized') redirect(dashboardLogInHref(lang));
  return <DashboardScreen lang={lang} data={data} action={nextActionOf(data)} />;
}

/** The parts of the page in their order. It makes no request. */
export function DashboardScreen({
  lang,
  data,
  action,
}: {
  lang: Lang;
  data: DashboardData;
  action: NextAction;
}): ReactElement {
  return (
    <div className="rb-dash-page">
      <PageHeader title={t(lang, 'nav.dashboard')} />
      <NextActionBand lang={lang} data={data} action={action} />
      <Tiles lang={lang} data={data} action={action} />
      <div className="rb-dash-cols">
        <ApplicationList lang={lang} applications={data.applications} />
        <Dates lang={lang} data={data} />
      </div>
    </div>
  );
}
