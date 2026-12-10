// The server pages /log-in and /log-out (and /bn/...). Each reads the session cookie and asks C
// for the account of the session: a candidate who is logged in never sees the log-in form, and
// /log-out with no session goes to the log-in page. A GET never ends a session (decision P4).
import { loadSiteSettings, pageTitle, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { loadAccountView } from '../../lib/account-api.server';
import { logInHrefFor, parseNotice } from '../../lib/account-paths';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import { safeReturnTo } from '../../lib/return-to';
import { LogInForm } from './LogInForm';
import { LogOutForm } from './LogOutForm';
import { at } from './messages';

export type PageQuery = Promise<Record<string, string | string[] | undefined>>;

async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** A valid session: redirect(safeReturnTo(returnTo, lang)). If not: LogInForm. */
export async function logInPage(lang: Lang, query: PageQuery): Promise<ReactElement> {
  const params = await query;
  const target = safeReturnTo(params.returnTo, lang);
  let loggedIn = false;
  try {
    loggedIn = (await loadAccountView(await sessionToken())).status === 'ok';
  } catch {
    // An error of C: the form shows, so the candidate can log in again.
  }
  if (loggedIn) redirect(target);
  return (
    <LogInForm
      lang={lang}
      target={target}
      notice={parseNotice(params.notice)}
      helpline={loadSiteSettings().helpline}
    />
  );
}

/** No session: redirect to the log-in page. If not: LogOutForm. A GET never ends a session. */
export async function logOutPage(lang: Lang): Promise<ReactElement> {
  const loaded = await loadAccountView(await sessionToken());
  if (loaded.status !== 'ok') redirect(logInHrefFor(lang));
  return <LogOutForm lang={lang} />;
}

/** The title of the page; the search engines do not keep the account pages. */
export function logInMetadata(lang: Lang, page: 'logIn' | 'logOut'): Metadata {
  const key = page === 'logIn' ? 'account.logIn.title' : 'account.logOut.title';
  return { title: pageTitle([at(lang, key)]), robots: 'noindex' };
}
