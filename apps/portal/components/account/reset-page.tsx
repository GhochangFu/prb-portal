// The page /reset-password and /bn/reset-password (server). A candidate with a valid session goes
// to the profile; each other request gets the reset flow (the same page with and without an
// account, Review Focus 5).
import { languageHref, loadSiteSettings, pageTitle, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { loadSessionUser } from '../../lib/account-api.server';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import { otpMaxTries } from '../../lib/portal-env';
import { at } from './messages';
import { ResetFlow } from './ResetFlow';

/** A valid session goes to /profile (or /bn/profile). If not: ResetFlow. */
export async function resetPage(lang: Lang): Promise<ReactElement> {
  // An error of C gives no user: the page still shows the flow.
  const user = await loadSessionUser((await cookies()).get(SESSION_COOKIE)?.value);
  if (user !== undefined) redirect(languageHref('/profile', lang));
  return <ResetFlow lang={lang} maxTries={otpMaxTries()} helpline={loadSiteSettings().helpline} />;
}

export function resetMetadata(lang: Lang): Metadata {
  return { title: pageTitle([at(lang, 'account.reset.title')]), robots: 'noindex' };
}
