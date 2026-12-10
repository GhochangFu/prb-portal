import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { contactMetadata, contactPage } from '../../../../components/account/contact-page';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return contactMetadata('bn', 'sms');
}

export default function BengaliChangeMobilePage(): Promise<ReactElement> {
  return contactPage('bn', 'sms');
}
