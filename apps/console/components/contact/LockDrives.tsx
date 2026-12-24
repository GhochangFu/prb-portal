// The warning before a staff lock (R1-116, rule 8): each open drive that closes in the next 72 hours,
// because a candidate with a locked account cannot submit.
import { Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ClosingDriveView } from '../../lib/contact-view';
import { formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT, LOCK_TEXT } from '../../lib/messages';

export function LockDrives({
  drives,
}: {
  drives: readonly ClosingDriveView[];
}): ReactElement | null {
  if (drives.length === 0) return null;
  return (
    <Notice tone="warning" title={LOCK_TEXT.drivesTitle}>
      <p>{LOCK_TEXT.drivesLead}</p>
      <ul>
        {drives.map((drive) => (
          <li key={drive.driveCode}>
            {CONTACT_TEXT.driveLine(drive.name, formatTime(drive.closesAt))}
          </li>
        ))}
      </ul>
    </Notice>
  );
}
