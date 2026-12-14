// The main grid of layout A (R1-58, revamp §6.2 item 4): the step card (flexible width) and the
// side column of 300 px. Below 1200 px the side column goes under the step card. The step card is
// first in the DOM, so the reading order and the tab order are the visual order.
import type { ReactElement, ReactNode } from 'react';

export function WorkspaceLayout({
  side,
  children,
}: {
  side: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="rb-workspace">
      <div className="rb-workspace-main">{children}</div>
      <div className="rb-workspace-side">{side}</div>
    </div>
  );
}
