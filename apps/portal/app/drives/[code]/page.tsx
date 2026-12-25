import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { advertMetadata, advertPage, type AdvertProps } from '../../../components/advert/page';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(props: AdvertProps): Promise<Metadata> {
  return advertMetadata(props, 'en');
}

export default function AdvertisementPage(props: AdvertProps): Promise<ReactElement> {
  return advertPage(props, 'en');
}
