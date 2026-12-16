import type { ReactElement } from 'react';
import { applicationsPage } from '../../../components/applications/ApplicationsScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export default function BengaliApplicationsPage(): Promise<ReactElement> {
  return applicationsPage('bn');
}
