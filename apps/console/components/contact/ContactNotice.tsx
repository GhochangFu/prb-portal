'use client';
// The notice of a request page after a cancel (R1-105): it takes the focus. The text comes only
// from the closed list of the notices, never from the query text.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import type { ContactNoticeKey } from '../../lib/contact-view';
import { CONTACT_TEXT } from '../../lib/messages';

export function ContactNotice({ notice }: { notice: ContactNoticeKey }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div role="status" tabIndex={-1} ref={box}>
      <Notice tone={notice === 'cancelled' ? 'success' : 'warning'}>
        {CONTACT_TEXT.notices[notice]}
      </Notice>
    </div>
  );
}
