// A version with no re-check of the applications (a first publish, or no publish yet): status
// 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import { DRIVE_TEXT } from '../../../../../../lib/messages';

export default function RecheckNotFound() {
  return (
    <>
      <PageHeader title={DRIVE_TEXT.recheckNotFound} />
      <p>
        <a href="/drives">{DRIVE_TEXT.driveLink}</a>
      </p>
    </>
  );
}
