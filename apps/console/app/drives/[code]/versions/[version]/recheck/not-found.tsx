// A version with no re-check of the applications (a first publish, or no publish yet): status
// 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';

export default function RecheckNotFound() {
  return (
    <>
      <PageHeader title="Re-check not found" />
      <p>
        <a href="/drives">Go to the drive configuration</a>
      </p>
    </>
  );
}
