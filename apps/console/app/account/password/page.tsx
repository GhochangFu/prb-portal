// The password change (a session page, proxy.ts). It is the only page of a staff member who must
// change the first password.
import { DetailCard, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { PasswordForm } from '../../../components/sign-in/PasswordForm';
import { readReturnTo } from '../../../lib/return-to';
import { queryValue, type SearchParams } from '../../../lib/search-params';

export const metadata: Metadata = { title: 'Change the password – WBPRB Admin Console' };

export default async function PasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  return (
    <>
      <PageStrip title="Change the password" />
      <DetailCard>
        <PasswordForm returnTo={readReturnTo(queryValue(params, 'returnTo'))} />
      </DetailCard>
    </>
  );
}
