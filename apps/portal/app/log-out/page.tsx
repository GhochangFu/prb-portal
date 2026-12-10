import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { logInMetadata, logOutPage } from '../../components/account/log-in-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return logInMetadata('en', 'logOut');
}

export default function LogOutPage(): Promise<ReactElement> {
  return logOutPage('en');
}
