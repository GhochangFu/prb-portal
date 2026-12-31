// The sign-in page (a page with no session, proxy.ts): the e-mail address and the password. The
// query notice shows a notice of a closed list (planner decision D3); the query returnTo is the
// page after the sign-in (only a path of the console). R1-45: the link to the password reset comes
// after the form.
import { Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { SignInForm } from '../../components/sign-in/SignInForm';
import { noticeText, TEXT } from '../../lib/messages';
import { readReturnTo } from '../../lib/return-to';
import { queryValue, type SearchParams } from '../../lib/search-params';

export const metadata: Metadata = { title: 'Sign in – WBPRB Admin Console' };

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const key = queryValue(params, 'notice');
  const notice = noticeText(key);
  return (
    <>
      <PageStrip icon="lock" title="Sign in" lead="Sign in with your staff account." />
      {notice === undefined ? null : key === 'password-reset' ? (
        // R1-45: the end of the password reset is announced (role="status").
        <Notice tone="success" announce>
          {notice}
        </Notice>
      ) : (
        <Notice tone="info">{notice}</Notice>
      )}
      <SignInForm returnTo={readReturnTo(queryValue(params, 'returnTo'))} />
      <p>
        <a href="/sign-in/forgot">{TEXT.forgotLink}</a>
      </p>
    </>
  );
}
