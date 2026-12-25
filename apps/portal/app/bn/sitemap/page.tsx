import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { sitemapMetadata, sitemapPage } from '../../../components/text-page/pages';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return sitemapMetadata('bn');
}

export default function BengaliSitemap(): ReactElement {
  return sitemapPage('bn');
}
