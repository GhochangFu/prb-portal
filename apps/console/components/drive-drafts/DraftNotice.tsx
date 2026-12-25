'use client';
// The notice of a page of the configuration drafts after an action (R1-108), in the pattern of
// MasterNotice of R1-107: an element with role="status" that takes the focus. The text comes only
// from the closed list of the notices, never from the query text.
import { Notice, type NoticeTone } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftNoticeCode } from '../../lib/draft-view';

const TONES: Readonly<Record<DraftNoticeCode, NoticeTone>> = {
  started: 'success',
  exists: 'info',
  closed: 'warning',
  discarded: 'success',
  'names-saved': 'success',
  'dates-saved': 'success',
  'edit-window-saved': 'success',
  'posts-saved': 'success',
  'fees-saved': 'success',
  'seat-matrix-saved': 'success',
  'accept-saved': 'success',
  'send-saved': 'success',
  'cancel-saved': 'success',
  'next-version-saved': 'success',
  changed: 'warning',
  'send-closed': 'warning',
  'version-free': 'info',
  'drive-exists': 'warning',
};

export function DraftNotice({ notice }: { notice: DraftNoticeCode }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div role="status" tabIndex={-1} ref={box} autoFocus>
      <Notice tone={TONES[notice]}>{DRAFT_TEXT.notices[notice]}</Notice>
    </div>
  );
}
