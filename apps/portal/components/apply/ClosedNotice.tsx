'use client';
// The notice of a drive that is not open, above the answers with no control (R1-14). After a
// refusal drive_not_open of the submit (R1-16 a11y review, WCAG 2.4.3 and 4.1.3) the page asks for a
// settle: the notice then takes the focus and the live region of the page reads its text.
import { Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import { useSettleOnMount } from './ApplyLive';

/** The id of the box of the notice (tabindex -1). */
export const CLOSED_NOTICE_ID = 'rb-apply-closed';

export function ClosedNotice({ text }: { text: string }): ReactElement {
  useSettleOnMount(CLOSED_NOTICE_ID);
  return (
    <div id={CLOSED_NOTICE_ID} tabIndex={-1}>
      <Notice tone="info">{text}</Notice>
    </div>
  );
}
