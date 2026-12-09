import type { ReactElement } from 'react';
import { profilePage, type PageQuery } from '../../components/profile/ProfileScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export default function ProfilePage({
  searchParams,
}: {
  searchParams: PageQuery;
}): Promise<ReactElement> {
  return profilePage('en', searchParams);
}
