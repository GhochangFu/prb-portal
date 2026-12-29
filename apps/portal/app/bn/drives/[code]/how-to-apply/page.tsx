import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { guideMetadata, guidePage, type GuideProps } from '../../../../../components/guide/page';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(props: GuideProps): Promise<Metadata> {
  return guideMetadata(props, 'bn');
}

export default function BengaliHowToApplyPage(props: GuideProps): Promise<ReactElement> {
  return guidePage(props, 'bn');
}
