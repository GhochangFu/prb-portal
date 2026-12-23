// The dashboard frame (R1-62, revamp §6.5, lead decision L3): the h1, 1 lead line and the 4
// destinations of the menu as links in compact cards. The content of the dashboard comes with a
// later item. The page needs a session; it reads the account that the shell header reads
// (planner decision P8: the same cached request) and gives no value of it to the screen. R1-105: an
// open contact change request shows its banner here.
import {
  languageHref,
  loadSiteSettings,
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
import { SESSION_COOKIE, loadAccount, loadContactRequest } from '../../lib/candidate-api.server';
import type { OpenContactRequest } from '../../lib/contact-request-view';
import { dashboardLogInHref } from '../../lib/dashboard-paths';
import { ContactRequestBanner } from '../account/ContactRequestBanner';

/** The 4 destinations, in the order of the menu. */
const DESTS = ['adverts', 'applications', 'admit', 'profile'] as const;

/** { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' } */
export function dashboardMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'nav.dashboard')]), robots: 'noindex' };
}

/** The page /dashboard or /bn/dashboard. No session: redirect(dashboardLogInHref(lang)). */
export async function dashboardPage(lang: Lang): Promise<ReactElement> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [account, request] = await Promise.all([loadAccount(token), loadContactRequest(token)]);
  if (account.status !== 'ok' || request.status !== 'ok') redirect(dashboardLogInHref(lang));
  return (
    <DashboardScreen
      lang={lang}
      contactRequest={request.value.open ? request.value : undefined}
      helpline={request.value.open ? loadSiteSettings().helpline : undefined}
    />
  );
}

/** The h1, the lead line, the banner of an open request and the 4 destinations. It reads no data. */
export function DashboardScreen({
  lang,
  contactRequest,
  helpline = '',
}: {
  lang: Lang;
  contactRequest?: OpenContactRequest | undefined;
  helpline?: string | undefined;
}): ReactElement {
  return (
    <>
      <PageHeader title={t(lang, 'nav.dashboard')} lead={t(lang, 'dashboard.lead')} />
      {contactRequest === undefined ? null : (
        <ContactRequestBanner
          lang={lang}
          request={contactRequest}
          returnTo={languageHref(PORTAL_ROUTES.dashboard, lang)}
          helpline={helpline}
        />
      )}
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
