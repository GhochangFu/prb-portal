import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import { dashboardMetadata, dashboardPage } from '../../../components/dashboard/DashboardScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return dashboardMetadata('bn');
}

export default function BengaliDashboardPage(): Promise<ReactElement> {
  return dashboardPage('bn');
}
