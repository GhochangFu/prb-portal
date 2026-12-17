import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { drivesMetadata, drivesPage } from '../../../components/drives/DrivesScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return drivesMetadata('bn');
}

export default function BengaliDrivesPage(): Promise<ReactElement> {
  return drivesPage('bn');
}
