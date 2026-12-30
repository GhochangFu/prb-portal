import type { ReactElement } from 'react';
import { profilePreviewPage } from '../../../components/profile/ProfilePreview';
import type { PageQuery } from '../../../components/profile/ProfileScreen';

// Each answer is made for the session of the request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export default function ProfilePreviewPage({
  searchParams,
}: {
  searchParams: PageQuery;
}): Promise<ReactElement> {
  return profilePreviewPage('en', searchParams);
}
