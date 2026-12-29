// The pages /account/change-mobile and /account/change-email (and /bn/...): the server reads the
// account of the session, and the client flow changes the value with 2 OTPs.
import { languageHref, PageHeader, pageTitle, type Lang } from '@prb/ui';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { loadAccountView } from '../../lib/account-api.server';
import { ACCOUNT_ROUTES, logInHrefFor } from '../../lib/account-paths';
import { SESSION_COOKIE } from '../../lib/candidate-api.server';
import { loadProfileApplications } from '../../lib/own-applications.server';
import { otpMaxTries } from '../../lib/portal-env';
import { AccountFrame } from './AccountFrame';
import { ContactChangeFlow } from './ContactChangeFlow';
import { at } from './messages';
import { SessionWarning } from './SessionWarning';

type Channel = 'sms' | 'email';

function titleOf(lang: Lang, channel: Channel): string {
  return at(
    lang,
    channel === 'sms' ? 'account.contact.changeMobile' : 'account.contact.changeEmail',
  );
}

/** The title and robots noindex of the page. */
export function contactMetadata(lang: Lang, channel: Channel): Metadata {
  return { title: pageTitle([titleOf(lang, channel)]), robots: 'noindex' };
}

/** No session: the log-in page with the path of the page as the return path. If not: the flow. */
export async function contactPage(lang: Lang, channel: Channel): Promise<ReactElement> {
  const route = channel === 'sms' ? ACCOUNT_ROUTES.changeMobile : ACCOUNT_ROUTES.changeEmail;
  const path = languageHref(route, lang);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [account, applications] = await Promise.all([
    loadAccountView(token),
    // R1-147: an application stores the mobile number and the email ID at the submit.
    loadProfileApplications(token, lang),
  ]);
  if (account.status !== 'ok') redirect(logInHrefFor(lang, { returnTo: path }));
  const current = channel === 'sms' ? account.value.mobile : account.value.email;
  return (
    <>
      <AccountFrame head={<PageHeader title={titleOf(lang, channel)} />}>
        <ContactChangeFlow
          lang={lang}
          channel={channel}
          current={current}
          maxTries={otpMaxTries()}
          applications={applications}
        />
      </AccountFrame>
      <SessionWarning lang={lang} returnTo={path} />
    </>
  );
}
