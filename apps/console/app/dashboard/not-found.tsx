// A drive in the URL that is not a ready drive of the scope: status 404. The page never shows the
// value of the URL.
import { PageStrip } from '@prb/ui';
import { TEXT } from '../../lib/messages';

export default function DriveNotFound() {
  return (
    <>
      <PageStrip title={TEXT.driveNotFound} />
      <p>
        <a href="/dashboard">Go to the dashboard</a>
      </p>
    </>
  );
}
