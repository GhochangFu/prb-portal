'use client';
// The heading of the results of the audit log (R1-28): an h2 with tabIndex -1. After the redirect
// of the filter form to '…#results', it takes the focus, so a screen reader starts at the results.
// The browser itself also gives it the focus when it reads '#results'. The effect runs later, when the
// scripts are there: it does nothing if the person has already moved the focus.
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';

export function FocusHeading({ id, children }: { id: string; children: ReactNode }): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    const moved = active !== null && active !== document.body;
    if (!moved && window.location.hash === `#${id}`) heading.current?.focus();
  }, [id]);
  return (
    <h2 id={id} tabIndex={-1} ref={heading}>
      {children}
    </h2>
  );
}
