import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { signUpMetadata, signUpPage } from '../../../components/account/sign-up-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return signUpMetadata('bn', 'flow');
}

export default function BengaliSignUpPage(): Promise<ReactElement> {
  return signUpPage('bn');
}
