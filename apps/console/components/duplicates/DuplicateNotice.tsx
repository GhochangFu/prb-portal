'use client';
// The notice of the pair page after an action (R1-26): the text in an element with role="status"
// and tabindex="-1", which takes the focus (the pattern of StatusMessage of R1-29: the server HTML
// has autofocus, and the effect moves the focus again when the notice changes). The text comes
// only from the closed list of the notices, never from the query text.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import type { DuplicateNoticeKey } from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';

// The notices of a completed action. The 2 notices of a 409 are warnings.
const DONE: readonly DuplicateNoticeKey[] = [
  'confirmed',
  'refused',
  'unlinked',
  'unlinked-still-linked',
];

export function DuplicateNotice({ notice }: { notice: DuplicateNoticeKey }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div role="status" tabIndex={-1} ref={box} autoFocus>
      <Notice tone={DONE.includes(notice) ? 'success' : 'warning'}>
        {DUPLICATE_TEXT.notices[notice]}
      </Notice>
    </div>
  );
}
