import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { logInMetadata, logOutPage } from '../../../components/account/log-in-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return logInMetadata('bn', 'logOut');
}

export default function BengaliLogOutPage(): Promise<ReactElement> {
  return logOutPage('bn');
}
