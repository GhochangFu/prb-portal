'use client';
// A notice of the audit log page after an export (R1-28): an error Notice that takes the focus,
// in the pattern of components/drives/StatusMessage.tsx. The text comes only from the closed list
// of the notices, never from the query text.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import type { AuditNoticeKey } from '../../lib/audit-view';
import { AUDIT_TEXT } from '../../lib/messages';

const TEXTS: Readonly<Record<AuditNoticeKey, string>> = {
  'export-too-large': AUDIT_TEXT.exportTooLarge,
  'export-failed': AUDIT_TEXT.cannotExport,
};

export function AuditNotice({ notice }: { notice: AuditNoticeKey }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [notice]);
  return (
    <div tabIndex={-1} ref={box} autoFocus>
      <Notice tone="danger" announce>
        {TEXTS[notice]}
      </Notice>
    </div>
  );
}
