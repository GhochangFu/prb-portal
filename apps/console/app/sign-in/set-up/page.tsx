// The TOTP enrolment of the first sign-in (proxy.ts: only with a pending cookie). The secret and
// the recovery codes go from the admin group to the browser only (EnrolmentFlow).
import type { Metadata } from 'next';
import { EnrolmentFlow } from '../../../components/sign-in/EnrolmentFlow';
import { readReturnTo } from '../../../lib/return-to';
import { queryValue, type SearchParams } from '../../../lib/search-params';

export const metadata: Metadata = {
  title: 'Set up the authenticator app – WBPRB Admin Console',
};

export default async function SetUpPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return <EnrolmentFlow returnTo={readReturnTo(queryValue(params, 'returnTo'))} />;
}
