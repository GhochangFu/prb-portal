'use client';
// The notice of a master data page after a change or an export (R1-107): the text in an element with
// role="status" and tabindex="-1", which takes the focus (the pattern of HoldNotice of R1-68). The
// text comes only from the closed list of the notices, never from the query text.
import { Notice, type NoticeTone } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import type { MasterNoticeKey } from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';

const TONES: Readonly<Record<MasterNoticeKey, NoticeTone>> = {
  added: 'success',
  renamed: 'success',
  inactive: 'success',
  active: 'success',
  unit: 'success',
  changed: 'warning',
  'no-change': 'info',
  'load-first': 'warning',
  'export-failed': 'danger',
};

export function MasterNotice({ notice }: { notice: MasterNoticeKey }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div role="status" tabIndex={-1} ref={box} autoFocus>
      <Notice tone={TONES[notice]}>{MASTER_TEXT.notices[notice]}</Notice>
    </div>
  );
}
