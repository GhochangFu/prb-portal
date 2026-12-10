import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { logInMetadata, logInPage, type PageQuery } from '../../../components/account/log-in-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return logInMetadata('bn', 'logIn');
}

export default function BengaliLogInPage({
  searchParams,
}: {
  searchParams: PageQuery;
}): Promise<ReactElement> {
  return logInPage('bn', searchParams);
}
