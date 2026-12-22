// The frame of an account screen (R1-62, revamp §6.5): the log-in, sign-up, password reset,
// contact change and log-out forms in 1 card of 480 px (30rem) in a centred column. No 'use client':
// a server page and a client flow use it.
import type { ReactElement, ReactNode } from 'react';

/**
 * The frame of an account screen: 1 centred column of 30rem with the head (the h1 and what comes
 * before it) and 1 card with the content. The card is not `rb-compact` (plan P6); its controls are
 * 38 px high on a desktop and 44 px on a phone, as on the other pages (R1-96).
 */
export function AccountFrame({
  head,
  children,
}: {
  head: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="rb-account">
      {head}
      <div className="rb-account-card">{children}</div>
    </div>
  );
}
