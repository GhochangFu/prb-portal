import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { signUpMetadata, signUpPage } from '../../components/account/sign-up-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return signUpMetadata('en', 'flow');
}

export default function SignUpPage(): Promise<ReactElement> {
  return signUpPage('en');
}
