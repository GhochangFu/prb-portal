// Placeholder of the drive configuration page. Task 15 of R1-29 replaces it with the drive list.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Drive configuration – WBPRB Admin Console',
};

export default function DrivesPage() {
  return <PageHeader title="Drive configuration" />;
}
