import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { textMetadata, textPage } from '../../../components/text-page/pages';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return textMetadata('help', 'bn');
}

export default function BengaliHelpPage(): ReactElement {
  return textPage('help', 'bn');
}
