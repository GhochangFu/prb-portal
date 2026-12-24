'use client';
// The link to the masters file (R1-107), in the pattern of ExportLink of R1-28: no `download`
// attribute (the browser saves the answer of the route as a file, and follows a 303 of the route to
// the page with a notice). A second activation within 3 s is ignored: 1 export, 1 audit event.
import { useRef, type MouseEvent, type ReactElement } from 'react';
import { MASTER_TEXT } from '../../lib/messages';

const GUARD_MS = 3_000;

export function MasterExportLink(): ReactElement {
  const last = useRef<number | null>(null);
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    const now = Date.now();
    if (last.current !== null && now - last.current < GUARD_MS) {
      event.preventDefault();
      return;
    }
    last.current = now;
  };
  return (
    <a className="rb-btn rb-btn-secondary" href="/master-data/export" onClick={onClick}>
      {MASTER_TEXT.exportLink}
    </a>
  );
}
