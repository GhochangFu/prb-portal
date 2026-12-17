'use client';
// The notice of the hold page after a decision (R1-68): the text in an element with role="status"
// and tabindex="-1", which takes the focus (the pattern of DuplicateNotice of R1-26). The text
// comes only from the closed list of the notices, never from the query text.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import type { HoldNoticeKey } from '../../lib/hold-view';
import { HOLD_TEXT } from '../../lib/messages';

export function HoldNotice({ notice }: { notice: HoldNoticeKey }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div role="status" tabIndex={-1} ref={box} autoFocus>
      <Notice tone={notice === 'already-decided' ? 'warning' : 'success'}>
        {HOLD_TEXT.notices[notice]}
      </Notice>
    </div>
  );
}
