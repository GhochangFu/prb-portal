'use client';
// The heading of the results of the audit log (R1-28): an h2 with tabIndex -1. After the redirect
// of the filter form to '…#results', it takes the focus, so a screen reader starts at the results.
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';

export function FocusHeading({ id, children }: { id: string; children: ReactNode }): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.location.hash === `#${id}`) heading.current?.focus();
  }, [id]);
  return (
    <h2 id={id} tabIndex={-1} ref={heading}>
      {children}
    </h2>
  );
}
