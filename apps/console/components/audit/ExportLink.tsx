'use client';
// "Export CSV" of the audit log (R1-28, planner decision D14): a link with the look of a secondary
// button to the export route, with no `download` attribute (the browser saves the answer of the
// route as a file, and follows a 303 of the route to the list page with a notice). A second
// activation within 3 s is ignored, so a double click or 2 × Enter starts 1 export.
import { useRef, type MouseEvent, type ReactElement } from 'react';
import { AUDIT_TEXT } from '../../lib/messages';

const GUARD_MS = 3_000;

export function ExportLink({ href }: { href: string }): ReactElement {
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
    <a className="rb-btn rb-btn-secondary" href={href} onClick={onClick}>
      {AUDIT_TEXT.exportCsv}
    </a>
  );
}
