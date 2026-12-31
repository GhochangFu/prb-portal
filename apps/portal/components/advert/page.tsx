// The route /drives/<code> and /bn/drives/<code> (server, R1-103). Everyone can open it: the session
// only changes the actions (R1-143: also with the application of the candidate in this drive). The advertisement comes from the public copy, which has no value of a
// visitor. A drive that is not published has no page (404).
import { Button, type Lang, languageHref, Notice, pageTitle, PORTAL_ROUTES, t } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { homeSessionUser } from '../../lib/account-api.server';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import { PDF_FAILED } from '../../lib/drive-paths';
import { viewRules } from '../../lib/guide-view';
import { loadGuide } from '../../lib/guides.server';
import { loadOwnApplications } from '../../lib/own-applications.server';
import { loadAdvertisement } from '../../lib/public-drives.server';
import { AdvertPath, AdvertScreen } from './AdvertScreen';

export interface AdvertProps {
  params: Promise<{ code: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export async function advertPage(
  { params, searchParams }: AdvertProps,
  lang: Lang,
): Promise<ReactElement> {
  const { code } = await params;
  const pdfFailed = (await searchParams)?.[PDF_FAILED.name] === PDF_FAILED.value;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [view, user, applications] = await Promise.all([
    loadAdvertisement(code),
    homeSessionUser(token),
    token === undefined ? [] : loadOwnApplications(token),
  ]);
  if (view.status === 'not_found') notFound();
  if (view.status === 'unavailable') return <Unavailable lang={lang} />;
  const { driveCode, configVersion } = view.advertisement;
  const guide = await loadGuide(driveCode);
  const application =
    user === undefined || applications === 'unauthorized'
      ? undefined
      : applications.find((item) => item.driveCode === driveCode);
  return (
    <AdvertScreen
      lang={lang}
      advertisement={view.advertisement}
      signedIn={user !== undefined}
      application={application}
      now={new Date(view.nowMs)}
      pdfFailed={pdfFailed}
      hasGuide={guide !== null}
      clearRules={guide === null ? null : viewRules(guide, configVersion, lang)}
    />
  );
}

/** The page when the public list has no answer. The guide of a drive (R1-144) uses it too. */
export function Unavailable({ lang }: { lang: Lang }): ReactElement {
  const title = t(lang, 'drives.title');
  return (
    <>
      <AdvertPath lang={lang} name={title} />
      <h1>{title}</h1>
      <Notice tone="warning">{t(lang, 'advert.unavailable')}</Notice>
      <Button variant="secondary" href={languageHref(PORTAL_ROUTES.home, lang)}>
        {t(lang, 'error.home')}
      </Button>
    </>
  );
}

/** `<name> – Advertisements – WBPRB`. The page of an unknown code has the title of the 404 page. */
export async function advertMetadata({ params }: AdvertProps, lang: Lang): Promise<Metadata> {
  const { code } = await params;
  const view = await loadAdvertisement(code);
  if (view.status === 'not_found') return {};
  const list = t(lang, 'drives.title');
  const parts = view.status === 'ok' ? [view.advertisement.names[lang], list] : [list];
  return { title: pageTitle(parts) };
}
