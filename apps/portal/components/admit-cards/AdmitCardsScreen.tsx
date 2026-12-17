// The minimal Admit cards page (R1-62, owner answer OQ3 (b) of 2026-12-17): the h1 and 1 empty
// line in the frame, until the admit-card item. The page needs a session; it reads only the account
// that the shell header reads (planner decision P8: the same cached request) and gives no value of
// it to the screen.
import { PageHeader, pageTitle, t, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadAccount } from '../../lib/candidate-api.server';
import { admitCardsLogInHref } from '../../lib/dashboard-paths';

/** { title: pageTitle([t(lang, 'nav.admit')]), robots: 'noindex' } */
export function admitCardsMetadata(lang: Lang): Metadata {
  return { title: pageTitle([t(lang, 'nav.admit')]), robots: 'noindex' };
}

/** The page /admit-cards or /bn/admit-cards. No session: redirect(admitCardsLogInHref(lang)). */
export async function admitCardsPage(lang: Lang): Promise<ReactElement> {
  const loaded = await loadAccount((await cookies()).get(SESSION_COOKIE)?.value);
  if (loaded.status !== 'ok') redirect(admitCardsLogInHref(lang));
  return <AdmitCardsScreen lang={lang} />;
}

/** The h1 and the empty line. It reads no data and makes no request. */
export function AdmitCardsScreen({ lang }: { lang: Lang }): ReactElement {
  return <PageHeader title={t(lang, 'nav.admit')} lead={t(lang, 'admitCards.empty')} />;
}
