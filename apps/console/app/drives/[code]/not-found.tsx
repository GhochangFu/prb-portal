// A drive in the URL that the admin group does not know, or a text that is not a drive code:
// status 404. The page never shows the value of the URL.
import { PageHeader } from '@prb/ui';
import { DRIVE_TEXT, TEXT } from '../../../lib/messages';

export default function DriveNotFound() {
  return (
    <>
      <PageHeader title={TEXT.driveNotFound} />
      <p>
        <a href="/drives">{DRIVE_TEXT.driveLink}</a>
      </p>
    </>
  );
}
