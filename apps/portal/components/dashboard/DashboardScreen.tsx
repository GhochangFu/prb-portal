// The dashboard (R1-62, revamp §6.5; R1-97 Task B3): the h1, the next action with the 1 primary link,
// the 4 tiles, the applications and the important dates. The page needs a session. The screen has
// only counts, names of drives, dates and states: no value of the profile or of an answer. Each part
// has its own state, so 1 failed request does not make the page fail. R1-105: the banner of an open
// contact change request is a security warning, so it comes directly after the h1.
import {
  languageHref,
  loadSiteSettings,
  Notice,
  PageHeader,
  pageTitle,
  PORTAL_ROUTES,
  t,
  type Lang,
} from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import type { ContactRequestState, OpenContactRequest } from '../../lib/contact-request-view';
import { dashboardLogInHref } from '../../lib/dashboard-paths';
import { ContactRequestBanner } from '../account/ContactRequestBanner';
import { ApplicationList } from './ApplicationList';
import { loadContactRequestPart, loadDashboard, type DashboardData, type Part } from './data';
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
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [data, request] = await Promise.all([
    loadDashboard(token, lang),
    loadContactRequestPart(token),
  ]);
  if (data === 'unauthorized' || request === 'unauthorized') redirect(dashboardLogInHref(lang));
  return (
    <DashboardScreen
      lang={lang}
      data={data}
      action={nextActionOf(data)}
      contactRequest={bannerOf(request)}
    />
  );
}

/** The open request; 'failed' when the read failed; undefined when there is no open request. */
function bannerOf(part: Part<ContactRequestState>): OpenContactRequest | 'failed' | undefined {
  if (part.status !== 'ok') return 'failed';
  return part.value.open ? part.value : undefined;
}

/** The parts of the page in their order. It makes no request. */
export function DashboardScreen({
  lang,
  data,
  action,
  contactRequest,
}: {
  lang: Lang;
  data: DashboardData;
  action: NextAction;
  contactRequest?: OpenContactRequest | 'failed' | undefined;
}): ReactElement {
  return (
    <div className="rb-dash-page">
      <PageHeader title={t(lang, 'nav.dashboard')} />
      {contactRequest === 'failed' ? (
        <div className="rb-contact-banner">
          <Notice tone="warning">
            <p>{t(lang, 'contactRequest.banner.unavailable')}</p>
          </Notice>
        </div>
      ) : contactRequest === undefined ? null : (
        <ContactRequestBanner
          lang={lang}
          request={contactRequest}
          returnTo={languageHref(PORTAL_ROUTES.dashboard, lang)}
          helpline={loadSiteSettings().helpline}
        />
      )}
      <NextActionBand lang={lang} data={data} action={action} />
      <Tiles lang={lang} data={data} action={action} />
      <div className="rb-dash-cols">
        <ApplicationList lang={lang} applications={data.applications} />
        <Dates lang={lang} data={data} />
      </div>
    </div>
  );
}
