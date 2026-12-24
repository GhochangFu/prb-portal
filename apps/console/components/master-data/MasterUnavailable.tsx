// The admin group gave no answer that a master data page knows (R1-107): no detail (design §16),
// only the request ID for the support.
import { Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import { MASTER_TEXT } from '../../lib/messages';

export function MasterUnavailable({ requestId }: { requestId: string }): ReactElement {
  return (
    <Notice tone="danger" announce>
      <p>{MASTER_TEXT.loadError}</p>
      <p>{MASTER_TEXT.requestId(requestId)}</p>
    </Notice>
  );
}
