// The text of a change of both values (R1-105, owner decision D5): the wait of 24 hours, and each
// drive of the candidate that closes before its end, with no exception.
import { Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ClosingDriveView } from '../../lib/contact-view';
import { formatTime } from '../../lib/helpdesk-view';
import { CONTACT_TEXT } from '../../lib/messages';

export function BothWait({ drives }: { drives: readonly ClosingDriveView[] }): ReactElement {
  return (
    <Notice tone="warning" title={CONTACT_TEXT.bothTitle} announce>
      <p>{CONTACT_TEXT.bothBody}</p>
      {drives.length === 0 ? null : (
        <>
          <p>{CONTACT_TEXT.drivesLead}</p>
          <ul>
            {drives.map((drive) => (
              <li key={drive.driveCode}>
                {CONTACT_TEXT.driveLine(drive.name, formatTime(drive.closesAt))}
              </li>
            ))}
          </ul>
          <p>{CONTACT_TEXT.noException}</p>
        </>
      )}
    </Notice>
  );
}
