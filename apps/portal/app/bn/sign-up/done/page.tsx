import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { signUpMetadata, signUpDonePage } from '../../../../components/account/sign-up-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return signUpMetadata('bn', 'done');
}

export default function BengaliSignUpDonePage(): Promise<ReactElement> {
  return signUpDonePage('bn');
}
