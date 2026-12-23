import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import {
  contactRequestMetadata,
  contactRequestPage,
} from '../../../components/account/contact-request-page';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return contactRequestMetadata('bn');
}

export default function BengaliContactRequestPage(): ReactElement {
  return contactRequestPage('bn');
}
