// The state of a contact change request, with the reason of a request that is not valid (R1-105).
import type { ReactElement } from 'react';
import { endReasonWord, stateWord } from '../../lib/contact-view';

export function StateText({
  state,
  endReason,
}: {
  state: string;
  endReason: string | null;
}): ReactElement {
  const reason = endReasonWord(endReason);
  return (
    <>
      {stateWord(state)}
      {reason === null ? null : (
        <>
          <br />
          <small>{reason}</small>
        </>
      )}
    </>
  );
}
