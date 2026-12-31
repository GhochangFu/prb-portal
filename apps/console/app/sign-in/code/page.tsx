// The second step of the sign-in (proxy.ts: only with a pending cookie): the code of the
// authenticator app or a recovery code.
import { PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { CodeForm } from '../../../components/sign-in/CodeForm';
import { readReturnTo } from '../../../lib/return-to';
import { queryValue, type SearchParams } from '../../../lib/search-params';

export const metadata: Metadata = { title: 'Enter the code – WBPRB Admin Console' };

export default async function CodePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <>
      <PageStrip
        icon="shield"
        title="Enter the code"
        lead="Open the authenticator app on your phone and type the 6-digit code for the console."
      />
      <CodeForm returnTo={readReturnTo(queryValue(params, 'returnTo'))} />
    </>
  );
}
