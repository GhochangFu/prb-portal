'use client';
// The shell of the console with the choice of the menu size (R1-161). A click changes the size in the
// page and keeps the choice with a POST in the background, so a form that is half filled stays. The
// shell itself sends no request (TC-R1-38-89). With no JavaScript the browser sends the same form.
import { ConsoleShell, type ConsoleShellProps, type MenuSize } from '@prb/ui';
import type { ReactElement } from 'react';

function keepMenuSize(size: MenuSize): void {
  // The answer is a redirect for the form with no JavaScript: do not follow it. When the call
  // fails, the size holds for this page only.
  void fetch('/menu-size', {
    method: 'POST',
    body: new URLSearchParams({ size }),
    redirect: 'manual',
  }).catch(() => undefined);
}

export function ConsoleFrame(props: Omit<ConsoleShellProps, 'onMenuSizeChange'>): ReactElement {
  return <ConsoleShell {...props} onMenuSizeChange={keepMenuSize} />;
}
