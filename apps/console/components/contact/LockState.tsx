// The staff lock of a candidate account (R1-116): the state as a word, and for a locked account the
// time in IST, the staff member and the reason as plain text.
import { ReviewList } from '@prb/ui';
import type { ReactElement } from 'react';
import { formatTime } from '../../lib/helpdesk-view';
import type { LockDetails } from '../../lib/lock-view';
import { LOCK_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

export function LockState({ lock }: { lock: LockDetails | null }): ReactElement {
  return (
    <ReviewList
      title={LOCK_TEXT.heading}
      rows={[
        { label: LOCK_TEXT.state, value: lock === null ? LOCK_TEXT.notLocked : LOCK_TEXT.locked },
        ...(lock === null
          ? []
          : [
              { label: LOCK_TEXT.lockedAt, value: formatTime(lock.lockedAt) },
              { label: LOCK_TEXT.lockedBy, value: lock.lockedByName },
              {
                label: LOCK_TEXT.lockReason,
                value: <span lang={langOf(lock.reason)}>{lock.reason}</span>,
              },
            ]),
      ]}
    />
  );
}
