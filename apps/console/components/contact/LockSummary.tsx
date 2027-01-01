// The staff lock on the page of a candidate (R1-116), only for a super admin: the state and the link
// to the lock page. A state that cannot be read does not stop the contact change.
import { Button } from '@prb/ui';
import type { ReactElement } from 'react';
import type { Loaded } from '../../lib/admin-api.server';
import { lockHref, type LockStateView } from '../../lib/lock-view';
import { LOCK_TEXT } from '../../lib/messages';
import { LockState } from './LockState';

export function LockSummary({
  candidateId,
  loaded,
}: {
  candidateId: string;
  loaded: Loaded<LockStateView>;
}): ReactElement {
  if (loaded.status !== 'ok') return <p>{LOCK_TEXT.unreadable}</p>;
  const { lock } = loaded.value;
  return (
    <>
      <LockState lock={lock}>
        <p>
          <Button variant="secondary" href={lockHref(candidateId)}>
            {LOCK_TEXT[lock === null ? 'lock' : 'unlock'].heading}
          </Button>
        </p>
      </LockState>
    </>
  );
}
