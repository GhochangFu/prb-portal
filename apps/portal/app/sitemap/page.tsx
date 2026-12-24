import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { sitemapMetadata, sitemapPage } from '../../components/text-page/pages';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return sitemapMetadata('en');
}

export default function Sitemap(): ReactElement {
  return sitemapPage('en');
}
