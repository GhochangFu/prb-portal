// The state of a contact change request, with the reason of a request that is not valid (R1-105).
import { StateBadge } from '@prb/ui';
import type { ReactElement } from 'react';
import { endReasonWord, stateWord } from '../../lib/contact-view';
import { contactRequestTone } from '../../lib/state-tone';

export function StateText({
  state,
  endReason,
  badge = false,
}: {
  state: string;
  endReason: string | null;
  /** In a list the state is a badge. */
  badge?: boolean;
}): ReactElement {
  const reason = endReasonWord(endReason);
  return (
    <>
      {badge ? (
        <StateBadge tone={contactRequestTone(state)}>{stateWord(state)}</StateBadge>
      ) : (
        stateWord(state)
      )}
      {reason === null ? null : (
        <>
          <br />
          <small>{reason}</small>
        </>
      )}
    </>
  );
}
