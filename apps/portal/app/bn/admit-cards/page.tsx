import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import {
  admitCardsMetadata,
  admitCardsPage,
} from '../../../components/admit-cards/AdmitCardsScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return admitCardsMetadata('bn');
}

export default function BengaliAdmitCardsPage(): Promise<ReactElement> {
  return admitCardsPage('bn');
}
