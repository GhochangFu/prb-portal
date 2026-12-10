import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { resetMetadata, resetPage } from '../../components/account/reset-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return resetMetadata('en');
}

export default function ResetPasswordPage(): Promise<ReactElement> {
  return resetPage('en');
}
