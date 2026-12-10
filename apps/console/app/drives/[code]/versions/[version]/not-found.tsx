// A version in the URL that the drive does not have, or a text that is not a version number:
// status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import { DRIVE_TEXT } from '../../../../../lib/messages';

export default function VersionNotFound() {
  return (
    <>
      <PageHeader title={DRIVE_TEXT.versionNotFound} />
      <p>
        <a href="/drives">{DRIVE_TEXT.driveLink}</a>
      </p>
    </>
  );
}
