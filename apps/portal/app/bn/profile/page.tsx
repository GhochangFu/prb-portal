import type { ReactElement } from 'react';
import { profilePage } from '../../../components/profile/ProfileScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export default function BengaliProfilePage(): Promise<ReactElement> {
  return profilePage('bn');
}
