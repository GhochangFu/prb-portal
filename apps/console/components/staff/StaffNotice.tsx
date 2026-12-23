'use client';
// The notice of the account page after a change (R1-106): the text in an element with role="status"
// and tabindex="-1", which takes the focus (the pattern of HoldNotice of R1-68). A refusal of the
// admin group is a warning, never a success. The text comes only from the closed lists of the
// notices and the refusals, never from the query text.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import { STAFF_TEXT } from '../../lib/staff-text';
import type { StaffNoticeKey, StaffRefusalKey } from '../../lib/staff-view';

export function StaffNotice(
  props: { notice: StaffNoticeKey } | { refusal: StaffRefusalKey },
): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const refused = 'refusal' in props;
  const text = refused ? STAFF_TEXT.refusals[props.refusal] : STAFF_TEXT.notices[props.notice];
  useEffect(() => {
    box.current?.focus();
  }, [text]);
  return (
    <div role="status" tabIndex={-1} ref={box} autoFocus>
      <Notice tone={refused ? 'warning' : 'success'}>{text}</Notice>
    </div>
  );
}
