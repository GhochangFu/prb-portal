// The pages /sign-up and /sign-up/done (and /bn/...) on the server. /sign-up: a candidate with a
// valid session goes to the profile; each other request gets the registration flow. /sign-up/done:
// the registration number of the session (read from C, never from the URL or a storage).
import {
  Button,
  Identifier,
  languageHref,
  Notice,
  PageHeader,
  PORTAL_ROUTES,
  pageTitle,
  type Lang,
} from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { loadAccountView, loadSessionUser } from '../../lib/account-api.server';
import { logInHrefFor } from '../../lib/account-paths';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import { otpMaxTries } from '../../lib/portal-env';
import { AccountFrame } from './AccountFrame';
import { at } from './messages';
import { SignUpFlow } from './SignUpFlow';

async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** /sign-up: a session that is valid goes to /profile (or /bn/profile). If not: SignUpFlow. */
export async function signUpPage(lang: Lang): Promise<ReactElement> {
  // An error of C gives no user: the page still shows the flow.
  const user = await loadSessionUser(await sessionToken());
  if (user !== undefined) redirect(languageHref(PORTAL_ROUTES.profile, lang));
  return <SignUpFlow lang={lang} maxTries={otpMaxTries()} />;
}

/** /sign-up/done: no session goes to the log-in page. If not: the registration number and the name. */
export async function signUpDonePage(lang: Lang): Promise<ReactElement> {
  const loaded = await loadAccountView(await sessionToken());
  if (loaded.status !== 'ok') redirect(logInHrefFor(lang));
  const { registrationNumber, name } = loaded.value;
  return (
    <AccountFrame
      head={
        <>
          <Notice tone="success">{at(lang, 'account.done.ready')}</Notice>
          <PageHeader title={at(lang, 'account.done.h1')} />
        </>
      }
    >
      <p>
        <Identifier>{registrationNumber}</Identifier>
      </p>
      <p>{name}</p>
      <p>{at(lang, 'account.done.keep')}</p>
      <Button variant="primary" href={languageHref(PORTAL_ROUTES.profile, lang)}>
        {at(lang, 'account.done.profile')}
      </Button>
    </AccountFrame>
  );
}

export function signUpMetadata(lang: Lang, page: 'flow' | 'done'): Metadata {
  const title =
    page === 'flow'
      ? pageTitle([at(lang, 'account.signUp.step1'), at(lang, 'account.signUp.title')])
      : pageTitle([at(lang, 'account.done.title')]);
  return { title, robots: 'noindex' };
}
